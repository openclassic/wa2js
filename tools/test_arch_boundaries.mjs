import {parse} from "vue/compiler-sfc";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import ts from "typescript";

const config = "tsconfig.portable.json";
const { config: json, error } = ts.readConfigFile(config, ts.sys.readFile);
assert(!error, error?.messageText);
assert.deepEqual(json.include, ["src/engine/**/*.ts"]);
assert.deepEqual(json.compilerOptions.lib, ["ES2022"]);
assert.deepEqual(json.compilerOptions.types, []);
assert.equal(json.compilerOptions.strict, true);
assert.equal(json.compilerOptions.skipLibCheck, false);
const parsed = ts.parseJsonConfigFileContent(json, ts.sys, process.cwd());
const program = ts.createProgram(parsed.fileNames, parsed.options);
const inside = (path, root) => path === root || path.startsWith(root + sep);
const engine = resolve("src/engine");
const web = resolve("src/platforms/web");
const ui = [resolve("src/views")];

for (const old of ["core", "input", "output", "ui"]) {
  assert(!existsSync(join("src", old)), `Legacy directory: ${old}`);
}

for (const entry of readdirSync("src")) {
  assert(["engine","platforms","views","main.ts","vite-env.d.ts"].includes(entry),"Unexpected src entry: "+entry);
}

function checkImports(file, source, portable, component=false) {
  const fail = reason => assert.fail(`${file}: ${reason}`);
  function visit(node) {
    let spec;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) spec = node.moduleSpecifier;
    if (ts.isExternalModuleReference(node)) spec = node.expression;
    if (ts.isImportTypeNode(node)) spec = node.argument.literal;
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
      spec = node.arguments[0];
      if (!spec || !ts.isStringLiteralLike(spec)) fail("nonliteral import");
    }
    if(component && ts.isIdentifier(node) && ["getContext","localStorage","indexedDB","AudioContext"].includes(node.text)) fail("component service " + node.text);
    if (portable && ts.isIdentifier(node) && node.text === "globalThis") fail("globalThis");
    if (spec) {
      const name = spec.text;
      const target = name.startsWith("/src/") || name.startsWith("src/") ? resolve(name.replace(/^\//, "")) :
        name.startsWith("@/") ? resolve("src", name.slice(2)) : resolve(dirname(file), name);
      if (component) {
        const root=resolve("src/views/vue");
        const child=name.endsWith(".vue") && inside(target,join(root,"components"));
        const style=name.endsWith(".css") && inside(target,join(root,"styles"));
        const vm=inside(target,join(engine,"vm")) && (node.importClause?.isTypeOnly || ts.isImportTypeNode(node));
        if (!(name==="vue" || child || style || vm || inside(target,join(root,"bridge"))))
          fail("component dependency " + name);
        ts.forEachChild(node, visit);
        return;
      }
      if (portable && (!/^\.\.?\//.test(name) || !inside(target, engine))) fail("external import " + name);
      if (inside(resolve(file), join(engine, "media")) &&
          !["media", "core", "data", "ports"].some(dir => inside(target, join(engine, dir))))
        fail("media dependency " + name);
      if (inside(resolve(file), join(engine, "render")) &&
          !["render", "core", "data", "ports"].some(dir => inside(target, join(engine, dir))))
        fail("render dependency " + name);
      if (inside(resolve(file), join(web, "renderer"))) {
        const path = target.replace(/\.[mc]?[jt]s$/, "");
        if (path === join(web, "runtime") || inside(path, join(web, "storage")) ||
            inside(path, join(engine, "persistence"))) fail("renderer persistence " + name);
      }
      if (inside(target,resolve("src/output")) || ui.some(root => inside(target, root)) || /^(?:vue|@vue|react|react-dom)(?:\/|$)|\.vue$/.test(name))
        fail("UI import " + name);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}

for (const root of ["src/engine", "src/platforms"]) {
  if (!existsSync(root)) continue;
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = resolve(entry.parentPath, entry.name);
    const portable = inside(file, engine);
    if (portable) assert(program.getRootFileNames().includes(file), `Outside portable compilation: ${file}`);
    if (!/\.[mc]?[jt]s$/.test(file)) {
      assert(!/\.(?:vue|[jt]sx)$/.test(file), `UI file: ${file}`);
      continue;
    }
    const source = program.getSourceFile(file) ?? ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
    checkImports(relative(".", file), source, portable);
  }
}

const components=resolve("src/views/vue");
if(existsSync(components)) for(const name of readdirSync(components,{recursive:true})){
  if(!name.endsWith(".vue"))continue;
  const file=join(components,name);
  const {descriptor,errors}=parse(readFileSync(file,"utf8"),{filename:file});
  assert.equal(errors.length,0,String(errors));
  for(const script of [descriptor.script,descriptor.scriptSetup]){
    if(!script)continue;
    assert(!script.src,"external component script");
    checkImports(file,ts.createSourceFile(file,script.content,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS),false,true);
  }
}

for (const source of program.getSourceFiles()) {
  if (!program.isSourceFileDefaultLibrary(source))
    assert(inside(resolve(source.fileName), engine), `External source: ${source.fileName}`);
  assert(!source.libReferenceDirectives.length || program.isSourceFileDefaultLibrary(source),
    `Library override: ${source.fileName}`);
}
const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)];
if (diagnostics.length) throw new Error(ts.formatDiagnostics(diagnostics, {
  getCanonicalFileName: name => name, getCurrentDirectory: process.cwd, getNewLine: () => "\n",
}));
console.log(`Architecture boundaries passed (${parsed.fileNames.length} portable files, 0 diagnostics)`);
