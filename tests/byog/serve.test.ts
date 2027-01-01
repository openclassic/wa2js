import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { expect, test } from "vite-plus/test";
import { servePack } from "../../tools/byog/serve.ts";

function status(url: string) {
  const req = new IncomingMessage(new Socket());
  req.url = url;
  req.method = "GET";
  const res = new ServerResponse(req);
  servePack(req, res, () => {
    throw new Error("Unexpected fallthrough for " + url);
  });
  expect(res.writableEnded).toBe(true);
  return res.statusCode;
}

test.each(["%77ork", "%6fracle", "%61sset-pack", "%64ist-pack", "%70ublic", "%2e%2e", "%5c"])(
  "servePack blocks single and double encoding of %s",
  (segment) => {
    expect(status("/" + segment + "/file")).toBe(404);
    expect(status("/" + segment.replaceAll("%", "%25") + "/file")).toBe(404);
  },
);

test("servePack rejects malformed and excessive encoding", () => {
  for (const path of ["/%xx", "/%25xx", "/%25252577ork/file"]) expect(status(path)).toBe(400);
});
