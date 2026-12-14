import { loginEdgeTunnel } from "./src/proxyip-source.js";
import { writeFileSync } from "fs";

async function run() {
  try {
    const cookie = await loginEdgeTunnel("https://tuhoic.pages.dev", "tuhoic");
    const response = await fetch("https://tuhoic.pages.dev/admin", { headers: { cookie } });
    const html = await response.text();
    writeFileSync("admin.html", html);
  } catch(e) {
    console.error(e);
  }
}
run();
