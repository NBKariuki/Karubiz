const { JSDOM } = require("jsdom");
const dom = new JSDOM(`<!doctype html><html><body><div id="app"></div></body></html>`,
  {url:"https://karu.test/", pretendToBeVisual:true});
global.window=dom.window; global.document=dom.window.document;
global.navigator=dom.window.navigator; global.HTMLElement=dom.window.HTMLElement;
global.Element=dom.window.Element; global.Node=dom.window.Node;
global.localStorage=dom.window.localStorage; global.getComputedStyle=dom.window.getComputedStyle;
global.requestAnimationFrame=cb=>setTimeout(cb,0); global.cancelAnimationFrame=clearTimeout;
global.IS_REACT_ACT_ENVIRONMENT=true;
global.fetch=async()=>{ throw new Error("network call escaped the stubs"); };
require("./bundle.cjs");
setTimeout(()=>process.exit(globalThis.__exit??0),4000);
