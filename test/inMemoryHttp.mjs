// Test-only in-process transport for machines where sockets aren't available.
// Uses the HTTP server's real handler, headers and response. No TCP, TLS, Firebase or DNS.
import {Server, ServerResponse} from "node:http";
import {Readable} from "node:stream";
import {once} from "node:events";
const endpoints=new Map();
let port=41000;
Server.prototype.listen=function(number,host) {
  // Vite may allocate a synthetic HMR listener when used as test middleware.
  if((number!==0 || host!=="127.0.0.1") && !(number===24678 && !host)) throw Error("Unexpected test endpoint");
  const p=++port;
  endpoints.set(String(p),this);
  this.address=()=>({port:p,address:host});
  this.close=callback=>{
    endpoints.delete(String(p));
    this.emit("close");
    callback?.();
    return this;
  };
  process.nextTick(()=>this.emit("listening"));
  return this;
};
globalThis.fetch=async function(url,options={}) {
  const u=new URL(url);
  const server=endpoints.get(u.port);
  if(u.hostname!=="127.0.0.1" || !server) throw Error("External connections disabled for this test");
  const headers={host:u.host,...Object.fromEntries(new Headers(options.headers))};
  const bytes=options.body?Buffer.from(options.body):null;
  if(bytes) headers["content-length"]=String(bytes.length);
  const req=Object.assign(Readable.from(bytes?[bytes]:[]),{
    url:u.pathname+u.search,method:options.method||"GET",headers,socket:{remoteAddress:"127.0.0.1"}
  });
  const res=new ServerResponse(req);
  const done=once(res,"close");
  let output;
  res.end=body=>{output=body;res.emit("close");return res;};
  await server.listeners("request")[0](req,res);
  await done;
  return new Response(output,{status:res.statusCode,headers:res.getHeaders()});
};
