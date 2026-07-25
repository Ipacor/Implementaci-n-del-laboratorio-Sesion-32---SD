# Laboratorio Sesión 32 — Modelos de consistencia: fuerte, eventual y causal

Objetivo: Analizar y comparar el comportamiento de la consistencia fuerte, eventual y causal en AURA, identificando el impacto del lag de replicación, desajustes temporales (dataAgeMs) y violaciones al orden causal.

Este laboratorio estudia cómo el lag de replicación y el desorden de eventos en redes asíncronas comprometen el estado operativo de AURA si no se definen garantías de consistencia claras por cada operación.

## Conceptos Clave del Laboratorio

```text
fuerte = validación en caliente contra primario (ej: status == MANTENIMIENTO bloquea asignaciones)
eventual = lectura de réplicas tolerando lag pero mitigando en UX (ej: indicando lastUpdatedAt / dataAgeMs)
causal = orden lógico de eventos (ej: BatteryCritical -> MissionCancelled, requiere causedBy y correlationId)
```

## Alcance

Esta sesión cubre validación en caliente contra el primario ante lecturas stale (consistencia fuerte), cálculo de desfase de datos en réplicas locales (consistencia eventual), desordenación de eventos/causalidad rota y su corrección mediante metadatos (consistencia causal).

Quedan explícitamente fuera de alcance:
- transacciones distribuidas en base de datos;
- instalación de etcd, ZooKeeper, Consul o bases de datos productivas;
- replicación activa de red real;
- consensos como Raft o Paxos;
- persistencia real en disco.

## Preparación

Nos posicionamos en el servicio de telemetría desde la raíz e instalamos las dependencias necesarias:

```bash
cd services/monitor-telemetria
npm install
```

## Validación y Pruebas Unitarias

Para verificar que el simulador y los contratos de consistencia funcionan correctamente, se ejecutan las pruebas unitarias del servicio:

```bash
# Ejecutar todas las pruebas del servicio de telemetría
npm test

# O ejecutar específicamente las pruebas de consistencia
node --test test/consistency-models-lab.test.js
```

## Comandos

Desde `services/monitor-telemetria`:

```bash
# Simular consistencia fuerte y validación de reasignación obsoleta
node src/consistency-models-lab.js --strong-consistency

# Simular consistencia eventual y cálculo de dataAgeMs
node src/consistency-models-lab.js --eventual-consistency

# Simular consistencia causal (orden de eventos y metadatos)
node src/consistency-models-lab.js --causal-consistency
```

Salida estructurada JSON para observabilidad:

```bash
node src/consistency-models-lab.js --strong-consistency --json
```

Línea de tiempo de eventos:

```bash
node src/consistency-models-lab.js --causal-consistency --timeline
```

---

## Modos del Laboratorio

| Modo | Qué demuestra | Pregunta de defensa |
|---|---|---|
| `strong-consistency` | Validación en primario bloquea una asignación intentada desde un dashboard stale (obsoleto). | ¿Por qué el Centro de Logística no debe decidir usando el estado del dashboard? |
| `eventual-consistency` | El dashboard expone datos stale pero incluye metadatos como la edad del dato (`dataAgeMs`) para mitigar riesgos en UX. | ¿Qué regla de diseño en UI/UX debe acompañar a una vista eventual? |
| `causal-consistency` | Compara un escenario de causalidad rota (efecto antes que causa) con uno de causalidad preservada (usando `causedBy`). | ¿Qué metadatos son necesarios para que el gestor de eventos identifique una violación causal? |

---

## Análisis de Evidencia

Los campos clave analizados en la evidencia estructurada de la simulación son:

*   `evidence.primaryState`: El estado vigente del dron en el nodo primario (ej: `MANTENIMIENTO`, versión 11).
*   `evidence.replicaState`: El estado atrasado en la réplica del dashboard (ej: `DISPONIBLE`, versión 10).
*   `evidence.assignmentDecision`: Decisión tomada por la validación en caliente (`aceptado` o `rechazado`).
*   `metrics.replica_lag_ms`: Lag de replicación entre el primario y la réplica.
*   `metrics.dashboard_data_age_ms`: Edad del dato que el operador ve en su pantalla.
*   `metrics.causal_order_violations`: Total de eventos recibidos sin que su causa (evento referenciado) exista en el historial.
*   `timeline`: Línea de tiempo que detalla los eventos ocurridos y su orden lógico de recepción.

---

## Relación con sesiones anteriores

- La Sesión 21 introdujo el concepto de tiempo físico e incertidumbre.
- La Sesión 23 y 24 establecieron orden lógico y causalidad mediante Lamport y Vector Clocks.
- La Sesión 26 definió ownership temporal mediante locks, leases y fencing tokens.
- La Sesión 27 estudió detección de fallas y liderazgos.
- La Sesión 32 consolida estos conceptos para definir qué garantías de lectura y escritura requiere cada operación de AURA sobre datos replicados.

---

## Puntos Clave de Defensa

- Entender e interpretar la regla: *"Fuerte para decidir, eventual para observar, causal para explicar"*.
- Analizar cómo la validación en caliente en el primario evita la doble asignación ante datos obsoletos (stale reads).
- Calcular la edad del dato (`dataAgeMs`) a partir del desfase de la réplica.
- Explicar el impacto del desorden de eventos en la consistencia causal (visualizar efectos sin causa).
- Justificar el uso de `causedBy` y `correlationId` en el historial de eventos para preservar el orden causal.

---

## Conclusiones Técnicas

La consistencia debe modelarse por operación y no de forma global en la base de datos. Para mantener la disponibilidad y la baja latencia en AURA, se minimizan las operaciones con consistencia fuerte y se aplican controles de flujo (metadatos) y mitigaciones en el cliente para los datos eventuales y causales.
