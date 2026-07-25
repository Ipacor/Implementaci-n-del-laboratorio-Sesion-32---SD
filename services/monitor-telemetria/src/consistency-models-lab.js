#!/usr/bin/env node

const BASE_TIME_MS = Date.UTC(2026, 6, 22, 18, 0, 0);

const CONSISTENCY_PRESETS = {
  "strong-consistency": {
    description: "La validación en caliente contra el primario evita la doble asignación de un dron en mantenimiento.",
    droneId: "Drone-Alpha-1",
    primary: { status: "MANTENIMIENTO", version: 11, updatedAt: BASE_TIME_MS - 1000 },
    replica: { status: "DISPONIBLE", version: 10, updatedAt: BASE_TIME_MS - 5000 }
  },
  "eventual-consistency": {
    description: "El dashboard lee de la réplica asíncrona; se acepta para observar pero se mitiga en la UX con dataAgeMs.",
    droneId: "Drone-Alpha-1",
    primary: { status: "MANTENIMIENTO", version: 11, updatedAt: BASE_TIME_MS - 1000 },
    replica: { status: "DISPONIBLE", version: 10, updatedAt: BASE_TIME_MS - 5000 }
  },
  "causal-consistency": {
    description: "Verifica que el efecto (misión cancelada) no se observe antes que la causa (batería crítica).",
    events: {
      cause: { id: "evt-battery-100", type: "BatteryCritical", droneId: "Drone-Alpha-1", timestamp: BASE_TIME_MS - 3000 },
      effect: { id: "evt-cancel-200", type: "MissionCancelled", droneId: "Drone-Alpha-1", causedBy: "evt-battery-100", correlationId: "corr-123", timestamp: BASE_TIME_MS - 2000 }
    }
  }
};

function formatIso(ms) {
  return new Date(ms).toISOString();
}

function simulateStrongConsistency(options = {}) {
  const preset = CONSISTENCY_PRESETS["strong-consistency"];
  const nowMs = options.nowMs ?? BASE_TIME_MS;
  const primaryState = { ...preset.primary };
  const replicaState = { ...preset.replica };
  const replicaLagMs = primaryState.updatedAt - replicaState.updatedAt;
  const dataAgeMs = nowMs - replicaState.updatedAt;

  // El operador intenta asignar basándose en el dashboard stale (que dice DISPONIBLE)
  const operatorAction = {
    action: "assignDrone",
    droneId: preset.droneId,
    missionId: "M-2001",
    basedOnReplicaVersion: replicaState.version
  };

  // Validación fuerte en caliente contra el primario
  let assignmentDecision;
  if (primaryState.status !== "DISPONIBLE") {
    assignmentDecision = {
      decision: "rechazado",
      reason: "dron_no_disponible_en_primario",
      currentPrimaryStatus: primaryState.status,
      attemptedMissionId: "M-2001"
    };
  } else {
    assignmentDecision = {
      decision: "aceptado",
      missionId: "M-2001"
    };
  }

  const events = [
    {
      eventId: "evt-write-primary",
      nodeId: "gestor-flota",
      label: "Dron marcado como MANTENIMIENTO en el primario",
      timestamp: primaryState.updatedAt,
      time: formatIso(primaryState.updatedAt),
      state: "MANTENIMIENTO v11"
    },
    {
      eventId: "evt-operator-read",
      nodeId: "centro-logistica",
      label: "Operador consulta disponibilidad en el dashboard (réplica desactualizada)",
      timestamp: nowMs - 500,
      time: formatIso(nowMs - 500),
      state: "DISPONIBLE v10 (atrasado)"
    },
    {
      eventId: "evt-assign-attempt",
      nodeId: "centro-logistica",
      label: "Intento de asignación de misión M-2001",
      timestamp: nowMs,
      time: formatIso(nowMs),
      state: "Intentando"
    },
    {
      eventId: "evt-validation-check",
      nodeId: "gestor-flota",
      label: `Validación síncrona en primario rechaza la asignación: el estado real es ${primaryState.status}`,
      timestamp: nowMs + 100,
      time: formatIso(nowMs + 100),
      state: "RECHAZADO"
    }
  ];

  return {
    mode: "strong-consistency",
    description: preset.description,
    droneId: preset.droneId,
    primaryState,
    replicaState,
    operatorAction,
    assignmentDecision,
    metrics: {
      replica_lag_ms: replicaLagMs,
      dashboard_data_age_ms: dataAgeMs,
      strong_validation_rejected_total: assignmentDecision.decision === "rechazado" ? 1 : 0,
      stale_read_detected_total: 0
    },
    events
  };
}

function simulateEventualConsistency(options = {}) {
  const preset = CONSISTENCY_PRESETS["eventual-consistency"];
  const nowMs = options.nowMs ?? BASE_TIME_MS;
  const primaryState = { ...preset.primary };
  const replicaState = { ...preset.replica };
  const replicaLagMs = primaryState.updatedAt - replicaState.updatedAt;
  const dataAgeMs = nowMs - replicaState.updatedAt;

  // Lectura del dashboard regional (solo para observar, eventual)
  const observationResult = {
    decision: "aceptado",
    dataAgeMs,
    lastUpdatedAt: replicaState.updatedAt,
    time: formatIso(replicaState.updatedAt),
    statusDisplayed: replicaState.status,
    uxMitigationApplied: true,
    uxMessage: `Actualizado hace ${Math.round(dataAgeMs / 1000)}s - Vista Informativa`
  };

  const events = [
    {
      eventId: "evt-write-primary",
      nodeId: "gestor-flota",
      label: "Dron marcado como MANTENIMIENTO en el primario",
      timestamp: primaryState.updatedAt,
      time: formatIso(primaryState.updatedAt),
      state: "MANTENIMIENTO v11"
    },
    {
      eventId: "evt-dashboard-observe",
      nodeId: "centro-logistica",
      label: "Dashboard regional lee réplica eventual y muestra DISPONIBLE",
      timestamp: nowMs,
      time: formatIso(nowMs),
      state: "DISPONIBLE v10 (atrasado con dataAgeMs)"
    }
  ];

  return {
    mode: "eventual-consistency",
    description: preset.description,
    droneId: preset.droneId,
    primaryState,
    replicaState,
    observationResult,
    metrics: {
      replica_lag_ms: replicaLagMs,
      dashboard_data_age_ms: dataAgeMs,
      strong_validation_rejected_total: 0,
      stale_read_detected_total: dataAgeMs > 0 ? 1 : 0
    },
    events
  };
}

function simulateCausalConsistency(options = {}) {
  const preset = CONSISTENCY_PRESETS["causal-consistency"];
  const causeEvent = preset.events.cause;
  const effectEvent = preset.events.effect;

  // Simulación A: Causalidad Rota (efecto llega antes que la causa)
  const timelineBroken = [
    {
      timestamp: effectEvent.timestamp,
      time: formatIso(effectEvent.timestamp),
      nodeId: "centro-logistica",
      label: "Dashboard recibe evento MissionCancelled",
      eventId: effectEvent.id,
      causalStatus: "VIOLACION",
      detail: `Efecto recibido sin causa visible en el historial. Causa esperada: ${effectEvent.causedBy}`
    },
    {
      timestamp: causeEvent.timestamp + 5000, // Causa llega tarde (después del efecto)
      time: formatIso(causeEvent.timestamp + 5000),
      nodeId: "monitor-telemetria",
      label: "Dashboard recibe evento BatteryCritical (Causa tardía)",
      eventId: causeEvent.id,
      causalStatus: "CONVERGIDO",
      detail: "Causa recibida; se restablece la coherencia histórica tardíamente."
    }
  ];

  // Simulación B: Causalidad Preservada (se bufferiza el efecto hasta tener la causa)
  const timelinePreserved = [
    {
      timestamp: causeEvent.timestamp,
      time: formatIso(causeEvent.timestamp),
      nodeId: "monitor-telemetria",
      label: "Dashboard recibe y procesa causa: BatteryCritical",
      eventId: causeEvent.id,
      causalStatus: "CORRECTO",
      detail: "Causa registrada en historial."
    },
    {
      timestamp: effectEvent.timestamp,
      time: formatIso(effectEvent.timestamp),
      nodeId: "centro-logistica",
      label: "Dashboard recibe efecto: MissionCancelled",
      eventId: effectEvent.id,
      causalStatus: "CORRECTO",
      detail: `Efecto aceptado: la causa ${effectEvent.causedBy} ya está en el historial.`
    }
  ];

  // Elegir qué simulación reportamos en base a flags o por defecto reportamos ambas estructuradas
  const causalViolationsCount = 1; // En la ruta rota

  return {
    mode: "causal-consistency",
    description: preset.description,
    causeEvent,
    effectEvent,
    brokenTimeline: timelineBroken,
    preservedTimeline: timelinePreserved,
    metrics: {
      replica_lag_ms: 0,
      dashboard_data_age_ms: 0,
      causal_order_violations: causalViolationsCount
    },
    events: timelineBroken.map(t => ({
      eventId: t.eventId,
      nodeId: t.nodeId,
      label: t.label,
      timestamp: t.timestamp,
      time: t.time,
      state: t.causalStatus
    }))
  };
}

function runConsistencyModelsLab(options = {}) {
  const mode = options.mode ?? "strong-consistency";
  if (mode === "strong-consistency") {
    return simulateStrongConsistency(options);
  }
  if (mode === "eventual-consistency") {
    return simulateEventualConsistency(options);
  }
  if (mode === "causal-consistency") {
    return simulateCausalConsistency(options);
  }

  throw new Error(`consistency mode '${mode}' is not supported. Use one of: strong-consistency, eventual-consistency, causal-consistency`);
}

function createConsistencyTimeline(raw) {
  return raw.events.map((event) => ({
    id: event.eventId,
    label: event.label,
    nodeId: event.nodeId,
    time: event.time,
    decision: event.state,
    detail: event.label
  }));
}

function createConsistencyMetrics(raw) {
  return raw.metrics;
}

function createConsistencyObservations(raw) {
  if (raw.mode === "strong-consistency") {
    return [
      "Una decisión crítica (como reasignación) exige consultar el estado vigente en el primario.",
      "La consistencia fuerte evita la doble asignación de drones al invalidar escrituras basadas en datos desactualizados (stale)."
    ];
  }
  if (raw.mode === "eventual-consistency") {
    return [
      "Las lecturas eventuales escalan el rendimiento del sistema distribuyendo la carga de lectura en réplicas locales.",
      "Los riesgos de stale reads se mitigan informando al usuario la antigüedad del dato (dataAgeMs) y limitando las acciones directas en UI."
    ];
  }
  return [
    "Procesar un efecto antes que su causa lógica rompe la coherencia y confunde a los usuarios u operadores.",
    "El uso de metadatos (causedBy, correlationId) permite bufferizar eventos desordenados para preservar el orden causal."
  ];
}

function createConsistencyDecisions(raw) {
  if (raw.mode === "strong-consistency") {
    return [
      {
        id: "validate-primary",
        title: "Validar en primario",
        decision: "validar-en-caliente",
        recommendation: "Valide la disponibilidad del dron síncronamente contra el primario antes de persistir una asignación."
      }
    ];
  }
  if (raw.mode === "eventual-consistency") {
    return [
      {
        id: "ux-mitigation",
        title: "Mitigación visual en UX",
        decision: "mostrar-data-age",
        recommendation: "Muestre la edad del dato (dataAgeMs) en dashboards eventuales y marque la vista como informativa."
      }
    ];
  }
  return [
    {
      id: "causal-metadata",
      title: "Preservar orden causal",
      decision: "transportar-causalidad",
      recommendation: "Exija metadatos causedBy y correlationId en eventos derivados para ordenar secuencias en el receptor."
    }
  ];
}

function createConsistencyLearning(raw, metrics) {
  if (raw.mode === "strong-consistency") {
    return {
      objective: "Comprender por qué la consistencia fuerte es necesaria para decisiones críticas en AURA.",
      keyMetrics: [
        { label: "Validaciones rechazadas", value: metrics.strong_validation_rejected_total, unit: "rechazos", meaning: "Intentos de asignación obsoletos bloqueados." },
        { label: "Lag de réplica", value: metrics.replica_lag_ms, unit: "ms", meaning: "Atraso temporal de la réplica respecto del primario." }
      ],
      checklist: [
        "Verifique que el intento de asignación sobre estado stale fue rechazado.",
        "Justifique por qué no se debe asignar drones usando datos eventuales."
      ],
      takeaway: "La consistencia fuerte garantiza integridad operacional para decisiones irreversibles."
    };
  }
  if (raw.mode === "eventual-consistency") {
    return {
      objective: "Observar lecturas eventuales y diseñar mitigaciones en UI/UX.",
      keyMetrics: [
        { label: "Edad del dato", value: metrics.dashboard_data_age_ms, unit: "ms", meaning: "Edad de la información mostrada en pantalla." },
        { label: "Lecturas stale detectadas", value: metrics.stale_read_detected_total, unit: "lecturas", meaning: "Lecturas que retornaron datos obsoletos tolerables." }
      ],
      checklist: [
        "Identifique el cálculo de dataAgeMs en el dashboard.",
        "Explique cómo mitigar el riesgo de stale read sin forzar consistencia fuerte."
      ],
      takeaway: "La consistencia eventual escala lecturas pero exige un diseño responsable en la interfaz de usuario."
    };
  }
  return {
    objective: "Evitar violaciones causales ordenando eventos asíncronos mediante metadatos.",
    keyMetrics: [
      { label: "Violaciones causales", value: metrics.causal_order_violations, unit: "violaciones", meaning: "Eventos recibidos antes de sus causas lógicas." }
    ],
    checklist: [
      "Compare la línea de tiempo de causalidad rota con la de causalidad preservada.",
      "Explique el rol del metadato causedBy para bufferizar efectos huérfanos."
    ],
    takeaway: "La consistencia causal mantiene coherente la historia del sistema en entornos reactivos asíncronos."
  };
}

function createConsistencyModelsLabResult(options = {}) {
  const raw = runConsistencyModelsLab(options);
  const metrics = createConsistencyMetrics(raw);
  const observations = createConsistencyObservations(raw);
  const decisions = createConsistencyDecisions(raw);

  return {
    labId: "consistency-models",
    session: 32,
    mode: raw.mode,
    title: "Sesión 32: Modelos de consistencia: fuerte, eventual y causal",
    summary: raw.description,
    inputs: { mode: raw.mode },
    metrics,
    observations,
    decisions,
    timeline: createConsistencyTimeline(raw),
    learning: createConsistencyLearning(raw, metrics),
    recommendations: decisions.map((d) => d.recommendation),
    raw
  };
}

function parseArgs(argv) {
  const options = { mode: "strong-consistency" };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--strong-consistency") {
      options.mode = "strong-consistency";
    } else if (arg === "--eventual-consistency") {
      options.mode = "eventual-consistency";
    } else if (arg === "--causal-consistency") {
      options.mode = "causal-consistency";
    } else if (arg === "--json") {
      options.json = true;
    } else if (arg === "--timeline") {
      options.timeline = true;
    } else if (arg === "--mode") {
      options.mode = argv[index + 1];
      index += 1;
    } else if (arg.startsWith("--mode=")) {
      options.mode = arg.split("=")[1];
    } else if (!arg.startsWith("--")) {
      options.mode = arg;
    }
  }

  return options;
}

function printTimeline(result) {
  console.log(`Línea de tiempo - ${result.title} [Modo: ${result.mode}]`);
  result.timeline.forEach((entry) => {
    console.log(`- [${entry.time}] Node: ${entry.nodeId} | Evento: ${entry.label} | Estado: ${entry.decision}`);
  });
}

function printReport(report) {
  console.log(`Laboratorio de Modelos de Consistencia: ${report.mode}`);
  console.log(`Resumen: ${report.summary}`);
  console.log("Observaciones:");
  report.observations.forEach((observation) => console.log(`- ${observation}`));
  console.log("Métricas:");
  Object.entries(report.metrics).forEach(([key, value]) => console.log(`- ${key}: ${value}`));
  console.log("Decisiones:");
  report.decisions.forEach((decision) => console.log(`- ${decision.title}: ${decision.decision}. ${decision.recommendation}`));

  const raw = report.raw;
  if (raw.mode === "strong-consistency") {
    console.log("\nEvidencia del escenario (Fuerte):");
    console.log(`- Dron: ${raw.droneId}`);
    console.log(`- Estado en Primario: ${JSON.stringify(raw.primaryState)}`);
    console.log(`- Estado en Réplica: ${JSON.stringify(raw.replicaState)}`);
    console.log(`- Intento de acción: ${JSON.stringify(raw.operatorAction)}`);
    console.log(`- Decisión de asignación: ${JSON.stringify(raw.assignmentDecision)}`);
  } else if (raw.mode === "eventual-consistency") {
    console.log("\nEvidencia del escenario (Eventual):");
    console.log(`- Dron: ${raw.droneId}`);
    console.log(`- Estado en Réplica: ${JSON.stringify(raw.replicaState)}`);
    console.log(`- Resultado de lectura eventual: ${JSON.stringify(raw.observationResult)}`);
  } else if (raw.mode === "causal-consistency") {
    console.log("\nEvidencia del escenario (Causal):");
    console.log("- Causa esperada:", JSON.stringify(raw.causeEvent));
    console.log("- Efecto esperado:", JSON.stringify(raw.effectEvent));
    console.log("\n[Causalidad ROTA (Efecto antes que causa)]");
    raw.brokenTimeline.forEach(t => console.log(`  * [${t.time}] ${t.label}: ${t.detail}`));
    console.log("\n[Causalidad PRESERVADA (Con bufferización por metadata)]");
    raw.preservedTimeline.forEach(t => console.log(`  * [${t.time}] ${t.label}: ${t.detail}`));
  }
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const result = createConsistencyModelsLabResult(options);
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (options.timeline) {
    printTimeline(result);
    return;
  }

  printReport(result);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = {
  BASE_TIME_MS,
  CONSISTENCY_PRESETS,
  parseArgs,
  runConsistencyModelsLab,
  createConsistencyModelsLabResult,
  simulateStrongConsistency,
  simulateEventualConsistency,
  simulateCausalConsistency
};
