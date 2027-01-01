import {spawnSync,execFileSync} from "node:child_process";
import {mkdirSync,existsSync} from "node:fs";
import {resolve} from "node:path";
import {homedir} from "node:os";
const dir=resolve("work/oracle");
export const env={...process.env,ZIG_LOCAL_CACHE_DIR:dir+"/local",ZIG_GLOBAL_CACHE_DIR:dir+"/cache"};
const ok=(cmd,args)=>spawnSync(cmd,args,{env,stdio:"ignore"}).status===0;
export function build(shim=false){
 mkdirSync(dir,{recursive:true});
 const zig=[process.env.ZIG,"zig",resolve(homedir(),".local/share/mise/installs/zig/latest/zig")].find(z=>z&&ok(z,["version"]));
 if(shim){
  const [cmd,...args]=zig?[zig,"cc","-target","x86-windows-gnu"]:["i686-w64-mingw32-gcc"];
  execFileSync(cmd,[...args,"-shared","-O2","tools/oracle/wa2_shim.def","tools/oracle/wa2_shim.c","-o",dir+"/d3d9.dll"],{env,stdio:"inherit"});
  return;
 }
 const pkg=spawnSync("pkg-config",["--cflags","--libs","unicorn"],{encoding:"utf8"});
 const root=resolve("work/spike/usr");
 if(pkg.status!==0&&!existsSync(root+"/include/unicorn/unicorn.h"))throw Error("Install Unicorn development files or provide work/spike/usr");
 const libs=pkg.status===0?pkg.stdout.trim().split(/\s+/):["-I"+root+"/include","-L"+root+"/lib64","-lunicorn"];
 if(pkg.status!==0)env.LD_LIBRARY_PATH=root+"/lib64"+(env.LD_LIBRARY_PATH?":"+env.LD_LIBRARY_PATH:"");
 const [cmd,...args]=ok("cc",["--version"])?["cc"]:[zig??"zig","cc",...(process.platform==="linux"?["-target",process.arch==="x64"?"x86_64-linux-gnu":"aarch64-linux-gnu"]:[])];
 execFileSync(cmd,[...args,"tools/oracle/wa2_unicorn.c",...libs,"-o",dir+"/wa2_unicorn"],{env,stdio:"inherit"});
}
if(import.meta.main)build(process.argv.includes("--shim"));
