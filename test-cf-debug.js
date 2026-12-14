import { checkCloudflareStrictReachability } from "./src/cloudflare.js";

async function run() {
  const ips = [
    "64.227.40.56",
    "209.97.185.204",
    "167.172.63.237",
    "139.59.186.54"
  ];
  
  for (const ip of ips) {
    console.log(`\nTesting ${ip}:`);
    try {
      const result = await checkCloudflareStrictReachability(ip);
      console.log(JSON.stringify(result, null, 2));
    } catch (e) {
      console.error(e);
    }
  }
}

run();
