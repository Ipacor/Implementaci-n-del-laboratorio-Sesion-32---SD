const test = require("node:test");
const assert = require("node:assert/strict");
const {
  BASE_TIME_MS,
  parseArgs,
  runConsistencyModelsLab,
  createConsistencyModelsLabResult,
  simulateStrongConsistency,
  simulateEventualConsistency,
  simulateCausalConsistency
} = require("../src/consistency-models-lab");

test("parseArgs soporta todos los modos de consistencia y flags", () => {
  assert.deepEqual(parseArgs(["--strong-consistency"]), { mode: "strong-consistency" });
  assert.deepEqual(parseArgs(["--eventual-consistency"]), { mode: "eventual-consistency" });
  assert.deepEqual(parseArgs(["--causal-consistency"]), { mode: "causal-consistency" });
  assert.deepEqual(parseArgs(["--json", "eventual-consistency"]), { mode: "eventual-consistency", json: true });
  assert.deepEqual(parseArgs(["--mode", "strong-consistency"]), { mode: "strong-consistency" });
  assert.deepEqual(parseArgs(["--timeline"]), { mode: "strong-consistency", timeline: true });
});

test("simulación de consistencia fuerte rechaza asignación sobre dron en mantenimiento", () => {
  const report = simulateStrongConsistency({ nowMs: BASE_TIME_MS });

  assert.equal(report.mode, "strong-consistency");
  assert.equal(report.primaryState.status, "MANTENIMIENTO");
  assert.equal(report.replicaState.status, "DISPONIBLE");
  assert.equal(report.assignmentDecision.decision, "rechazado");
  assert.equal(report.assignmentDecision.reason, "dron_no_disponible_en_primario");
  assert.equal(report.metrics.replica_lag_ms, 4000);
  assert.equal(report.metrics.dashboard_data_age_ms, 5000);
  assert.equal(report.metrics.strong_validation_rejected_total, 1);
});

test("simulación de consistencia eventual calcula dataAgeMs y aplica mitigación UX", () => {
  const report = simulateEventualConsistency({ nowMs: BASE_TIME_MS });

  assert.equal(report.mode, "eventual-consistency");
  assert.equal(report.replicaState.status, "DISPONIBLE");
  assert.equal(report.observationResult.decision, "aceptado");
  assert.equal(report.observationResult.dataAgeMs, 5000);
  assert.equal(report.observationResult.uxMitigationApplied, true);
  assert.equal(report.metrics.stale_read_detected_total, 1);
});

test("simulación de consistencia causal reporta timeline rota y preservada", () => {
  const report = simulateCausalConsistency();

  assert.equal(report.mode, "causal-consistency");
  assert.equal(report.causeEvent.id, "evt-battery-100");
  assert.equal(report.effectEvent.id, "evt-cancel-200");
  assert.equal(report.metrics.causal_order_violations, 1);
  assert.equal(report.brokenTimeline[0].causalStatus, "VIOLACION");
  assert.equal(report.preservedTimeline[0].causalStatus, "CORRECTO");
});

test("resultado estructurado de observabilidad posee todas las claves esperadas", () => {
  const result = createConsistencyModelsLabResult({ mode: "strong-consistency" });

  assert.equal(result.labId, "consistency-models");
  assert.equal(result.session, 32);
  assert.equal(result.title, "Sesión 32: Modelos de consistencia: fuerte, eventual y causal");
  assert.ok(result.metrics);
  assert.ok(result.observations.length > 0);
  assert.ok(result.decisions.length > 0);
  assert.ok(result.timeline.length > 0);
  assert.ok(result.learning);
  assert.ok(result.recommendations.length > 0);
});
