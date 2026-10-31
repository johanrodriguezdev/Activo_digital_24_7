import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { NotFoundError, ValidationError } from "@/server/errors";
import {
  addCompetitor,
  addExperiment,
  addFinding,
  addSource,
  analyzeSourcesWithAgent,
  createResearch,
  deleteSource,
  getResearch,
  listResearches,
  recordExperimentResult,
  suggestExperimentsWithAgent,
} from "@/server/modules/research/service";
import { createTestTenant } from "./helpers";

const base = { title: "Café de especialidad", niche: "Cafeterías pequeñas", customerProfile: "Dueños de cafeterías independientes" };

describe("investigaciones", () => {
  it("un hecho debe citar una fuente de la misma investigación", async () => {
    const ctx = await createTestTenant();
    const research = await createResearch(ctx, base);
    const other = await createResearch(ctx, { ...base, title: "Otra" });
    const foreignSource = await addSource(ctx, { researchId: other.id, title: "Fuente ajena", accessedAt: "2026-10-01" });

    await expect(addFinding(ctx, { researchId: research.id, kind: "FACT", statement: "El mercado crece." })).rejects.toBeInstanceOf(ValidationError);
    await expect(addFinding(ctx, { researchId: research.id, kind: "FACT", statement: "El mercado crece.", sourceId: foreignSource.id })).rejects.toBeInstanceOf(ValidationError);

    const source = await addSource(ctx, { researchId: research.id, title: "Informe sectorial", accessedAt: "2026-10-01", url: "https://example.org/informe" });
    const fact = await addFinding(ctx, { researchId: research.id, kind: "FACT", statement: "El mercado crece.", sourceId: source.id, confidence: "MEDIUM" });
    expect(fact.sourceId).toBe(source.id);
    const hypothesis = await addFinding(ctx, { researchId: research.id, kind: "HYPOTHESIS", statement: "Pagarían por formación." });
    expect(hypothesis.sourceId).toBeNull();

    // No se puede borrar una fuente que respalda hechos.
    await expect(deleteSource(ctx, source.id)).rejects.toBeInstanceOf(ValidationError);
    await expect(addSource(ctx, { researchId: research.id, title: "Futura", accessedAt: "2099-01-01" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("un precio de competidor requiere moneda y fuente", async () => {
    const ctx = await createTestTenant();
    const research = await createResearch(ctx, base);
    await expect(addCompetitor(ctx, { researchId: research.id, name: "Competidor A", observedPrice: "49" })).rejects.toBeInstanceOf(ValidationError);
    const source = await addSource(ctx, { researchId: research.id, title: "Web del competidor", accessedAt: "2026-10-10" });
    const competitor = await addCompetitor(ctx, { researchId: research.id, name: "Competidor A", observedPrice: "49", currency: "USD", sourceId: source.id });
    expect(competitor.observedPrice?.toString()).toBe("49");
    await expect(addCompetitor(ctx, { researchId: research.id, name: "Sin precio" })).resolves.toMatchObject({ observedPrice: null });
  });

  it("valida los resultados de experimentos", async () => {
    const ctx = await createTestTenant();
    const research = await createResearch(ctx, base);
    const experiment = await addExperiment(ctx, { researchId: research.id, type: "INTERVIEW", title: "Entrevistas", hypothesis: "Les duele X", successCriteria: "6 de 10" });
    await expect(recordExperimentResult(ctx, experiment.id, { status: "DONE", participants: "5", positiveSignals: "6" })).rejects.toBeInstanceOf(ValidationError);
    await expect(recordExperimentResult(ctx, experiment.id, { status: "DONE" })).rejects.toBeInstanceOf(ValidationError);
    await recordExperimentResult(ctx, experiment.id, { status: "DONE", participants: "10", positiveSignals: "7", resultSummary: "Interés alto" });
    const saved = await db.validationExperiment.findUniqueOrThrow({ where: { id: experiment.id } });
    expect(saved).toMatchObject({ status: "DONE", participants: 10, positiveSignals: 7, dataOrigin: "REAL" });
  });

  it("aísla las investigaciones por organización", async () => {
    const a = await createTestTenant();
    const b = await createTestTenant();
    const research = await createResearch(a, base);
    await expect(getResearch(b, research.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(addSource(b, { researchId: research.id, title: "Intrusa", accessedAt: "2026-10-01" })).rejects.toBeInstanceOf(NotFoundError);
    expect(await listResearches(b)).toHaveLength(0);
    expect(await listResearches(a)).toHaveLength(1);
  });

  it("guarda los hallazgos del agente vinculados a la ejecución y a las fuentes", async () => {
    const ctx = await createTestTenant();
    const research = await createResearch(ctx, base);
    await expect(analyzeSourcesWithAgent(ctx, research.id)).rejects.toBeInstanceOf(ValidationError);
    await addSource(ctx, { researchId: research.id, title: "Informe sectorial", accessedAt: "2026-10-01", notes: "El consumo creció." });

    const result = await analyzeSourcesWithAgent(ctx, research.id);
    expect(result).toMatchObject({ status: "SUCCEEDED", simulated: true });
    expect(result.saved).toBeGreaterThan(0);
    const findings = await db.researchFinding.findMany({ where: { researchId: research.id } });
    expect(findings).toHaveLength(result.saved);
    for (const f of findings) {
      expect(f.agentRunId).toBe(result.runId);
      if (f.kind === "FACT") expect(f.sourceId).not.toBeNull();
    }

    const suggestion = await suggestExperimentsWithAgent(ctx, research.id);
    expect(suggestion.status).toBe("SUCCEEDED");
    expect(await db.validationExperiment.count({ where: { researchId: research.id, status: "PLANNED" } })).toBe(suggestion.saved);
  });
});
