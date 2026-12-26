'use strict';

/** Reihenfolge der Rundum-Pflege. Ein Fehler in einem Schritt hält die übrigen nicht auf. */
const STEPS = [
    ['clean', 'Überflüssige Dateien entfernen'],
    ['signatures', 'Virenschutz aktualisieren'],
    ['scan', 'Auf Viren prüfen'],
    ['optimize', 'Laufwerk optimieren'],
    ['security', 'Sicherheit prüfen'],
];

async function runCare(tasks, onChange = () => {}) {
    const steps = STEPS.map(([id, title]) => ({ id, title, status: tasks[id] ? 'waiting' : 'skipped', detail: tasks[id] ? '' : 'Auf diesem PC nicht verfügbar' }));
    const update = (step, patch) => {
        Object.assign(step, patch);
        onChange(steps.map((s) => ({ ...s })));
    };
    for (const step of steps) {
        if (step.status === 'skipped') {
            continue;
        }
        update(step, { status: 'running' });
        try {
            update(step, { status: 'done', detail: await tasks[step.id]() });
        } catch (error) {
            update(step, { status: 'failed', detail: error.message });
        }
    }
    return steps;
}

module.exports = { runCare, STEPS };
