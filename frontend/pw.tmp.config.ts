import base from "./playwright.config";
export default { ...base, webServer: undefined, use: { ...base.use, channel: undefined, trace: "off" as const, launchOptions: { executablePath: "/opt/pw-browsers/chromium" } } };
