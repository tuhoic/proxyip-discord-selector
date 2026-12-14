import { checkCloudflareStrictReachability } from "./src/cloudflare.js";
checkCloudflareStrictReachability("157.254.18.180").then(console.log).catch(console.error);
