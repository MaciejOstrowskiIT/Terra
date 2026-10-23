export const networkDiagnostics = {
  state: "Single Player",
  rtt: 0,
  jitter: 0,
  inBytes: 0,
  outBytes: 0,
  inMessages: 0,
  outMessages: 0,
  incomingBytesPerSecond: 0,
  outgoingBytesPerSecond: 0,
  incomingMessagesPerSecond: 0,
  outgoingMessagesPerSecond: 0,
  snapshotsPerSecond: 0,
  entities: 0,
  interpolation: 120,
  predictionError: 0,
  reconciliations: 0,
  tickMs: 0,
  overruns: 0,
  endpoint: "",
  roomId: "",
  reconnects: 0,
  simulationTick: 0,
  lastSnapshotAt: 0,
  snapshotAge: 0,
  lastPatchBytes: 0,
  maxPatchBytes: 0,
  interpolationSamples: 0,
  interpolationCorrections: 0,
  pendingInputs: 0,
  replayedInputs: 0,
  aoiRegions: 0,
  serverPlayers: 0,
  serverEntities: 0,
  sharedViews: 0,
  serializationMs: null as number | null,
  databaseMs: null as number | null,
  queuedBytes: 0,
  incomingCategories: {} as Record<string, number>,
  categories: {} as Record<string, number>,
};
export function payloadCategory(data: Uint8Array): string {
  if (data[0] === 15) return "schemaPatch";
  if (data[0] === 14) return "schemaFull";
  if (data[0] === 13 && (data[1] & 0xe0) === 0xa0)
    return new TextDecoder().decode(data.subarray(2, 2 + (data[1] & 31)));
  return "protocol";
}
export function networkReport(): string {
  const d = networkDiagnostics,
    n = (v: number | null, digits = 1) =>
      v === null ? "N/A" : v.toFixed(digits);
  return `Network · ${d.state}\n${d.endpoint}\nRoom ${d.roomId} · reconnects ${d.reconnects} · server ${d.serverPlayers} players / ${d.serverEntities} entities\nRTT ${n(d.rtt)} ms · jitter ${n(d.jitter)} ms\nReceive ${n(d.incomingBytesPerSecond / 1024)} KiB/s · send ${n(d.outgoingBytesPerSecond / 1024)} KiB/s\nMessages ${n(d.incomingMessagesPerSecond)} / ${n(d.outgoingMessagesPerSecond)} per second\nSimulation tick ${d.simulationTick} · patches ${n(d.snapshotsPerSecond)} Hz · age ${n(d.snapshotAge, 0)} ms\nPatch last / max ${d.lastPatchBytes} / ${d.maxPatchBytes} B\nVisible entities ${d.entities} · AOI regions ${d.aoiRegions} · public views ${d.sharedViews}\nInterpolation ${d.interpolation} ms · samples ${d.interpolationSamples} · discontinuities ${d.interpolationCorrections}\nPrediction ${n(d.predictionError, 3)} m · reconciliations ${d.reconciliations}\nPending inputs ${d.pendingInputs} · replayed ${d.replayedInputs}\nServer tick ${n(d.tickMs, 2)} ms · overruns ${d.overruns}\nSchema encode + enqueue ${n(d.serializationMs, 2)} ms · DB commit ${n(d.databaseMs, 2)} ms\nSocket queue ${d.queuedBytes} B\nTraffic categories (B/s): ${Object.entries(
    d.categories,
  )
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([k, v]) => `${k} ${n(v, 0)}`)
    .join(", ")}`;
}
