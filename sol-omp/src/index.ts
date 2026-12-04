import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { loadConfig } from "./config.ts";
import { requireSupportedFeatures } from "./omp/action-fusion.ts";
import { registerUsageTelemetry, UsageLedger } from "./omp/usage.ts";
/** OMP injects its public SDK. No original Pi runtime is imported. */
export default async function solOmp(api: ExtensionAPI): Promise<void> {
  if (typeof api.pi?.getAgentDir !== "function") {
    throw new Error("sol-omp requires OMP's injected getAgentDir API");
  }
  const { config, path } = await loadConfig(api.pi.getAgentDir());
  // Reject an unsupported request before registering ANY event handler.
  requireSupportedFeatures(config);
  const usage = new UsageLedger();
  registerUsageTelemetry(api, usage);
  api.on("session_start", (_event, ctx) => {
    const loaded = `[sol-omp] loaded actionFusion=false config=${path}`;
    if (ctx.hasUI) ctx.ui.notify(loaded, "info");
    else console.error(loaded);
  });
}
