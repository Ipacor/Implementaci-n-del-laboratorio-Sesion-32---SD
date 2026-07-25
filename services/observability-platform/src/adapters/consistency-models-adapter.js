const { createConsistencyModelsLabResult } = require("../../../monitor-telemetria/src/consistency-models-lab");

const CONSISTENCY_MODES = [
  {
    id: "strong-consistency",
    title: "Consistencia fuerte",
    description: "Muestra cómo la validación síncrona contra el primario evita la doble asignación de un dron."
  },
  {
    id: "eventual-consistency",
    title: "Consistencia eventual",
    description: "Calcula dataAgeMs e ilustra el diseño responsable en dashboards de observación eventual."
  },
  {
    id: "causal-consistency",
    title: "Consistencia causal",
    description: "Compara el desorden lógico de eventos (causalidad rota) con el orden causal preservado mediante metadatos."
  }
];

function listConsistencyModelsModes() {
  return CONSISTENCY_MODES;
}

function runConsistencyModelsObservabilityLab(mode = "strong-consistency") {
  if (!CONSISTENCY_MODES.some((candidate) => candidate.id === mode)) {
    const error = new Error(`consistency-models mode '${mode}' is not available in the observability platform`);
    error.statusCode = 400;
    throw error;
  }

  return createConsistencyModelsLabResult({ mode });
}

module.exports = {
  listConsistencyModelsModes,
  runConsistencyModelsObservabilityLab
};
