"use client";

import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import type {
    ApiErrorResponse,
    ChatResponse,
    ModelResult,
    ModelsResponse,
} from "@/types/chat";

const MIN_LENGTH = 5;
const MAX_LENGTH = 4000;

function shortModelName(slug: string) {
    const base = slug.split("/").pop() ?? slug;
    // "openrouter/free" viraria só "free"; o meta-router precisa do nome completo.
    return base === "free" ? slug : base.replace(/:free$/, "");
}

async function askChat(question: string, model: string): Promise<ChatResponse> {
    const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, models: [model] }),
    });

    const data = (await res.json()) as ChatResponse | ApiErrorResponse;

    if (!res.ok) {
        const apiError = data as ApiErrorResponse;
        throw new Error(apiError.message ?? `Erro ${res.status}`);
    }

    return data as ChatResponse;
}

export function ChatForm() {
    const [question, setQuestion] = useState("");
    const [availableModels, setAvailableModels] = useState<string[]>([]);
    const [selectedModels, setSelectedModels] = useState<string[]>([]);
    const [maxSelected, setMaxSelected] = useState(3);
    const [modelsError, setModelsError] = useState<string | null>(null);
    const [loadingModels, setLoadingModels] = useState(true);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [results, setResults] = useState<ModelResult[] | null>(null);

    const isValid = question.trim().length >= MIN_LENGTH;
    const canSubmit = isValid && selectedModels.length > 0 && !loading;

    useEffect(() => {
        let cancelled = false;

        async function loadModels() {
            setLoadingModels(true);
            setModelsError(null);

            try {
                const res = await fetch("/api/models", { cache: "no-store" });
                const data = (await res.json()) as ModelsResponse | ApiErrorResponse;

                if (!res.ok) {
                    const apiError = data as ApiErrorResponse;
                    throw new Error(apiError.message ?? `Erro ${res.status}`);
                }

                const { models, defaults, maxPerRequest } = data as ModelsResponse;
                if (!cancelled) {
                    setAvailableModels(models);
                    setMaxSelected(maxPerRequest);
                    setSelectedModels(
                        (defaults.length > 0 ? defaults : models).slice(0, maxPerRequest),
                    );
                }
            } catch (err) {
                if (!cancelled) {
                    setModelsError(
                        err instanceof Error
                            ? err.message
                            : "Falha ao carregar modelos",
                    );
                }
            } finally {
                if (!cancelled) {
                    setLoadingModels(false);
                }
            }
        }

        void loadModels();
        return () => {
            cancelled = true;
        };
    }, []);

    function toggleModel(model: string) {
        setSelectedModels((current) =>
            current.includes(model)
                ? current.filter((item) => item !== model)
                : current.length < maxSelected
                  ? [...current, model]
                  : current,
        );
    }

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!canSubmit) return;

        setLoading(true);
        setError(null);
        setResults(null);

        const prompt = question.trim();
        const settled = await Promise.all(
            selectedModels.map(async (model) => {
                try {
                    const response = await askChat(prompt, model);
                    return {
                        requestedModel: model,
                        ok: true as const,
                        response,
                    };
                } catch (err) {
                    return {
                        requestedModel: model,
                        ok: false as const,
                        error:
                            err instanceof Error
                                ? err.message
                                : "Erro inesperado",
                    };
                }
            }),
        );

        setResults(settled);
        if (settled.every((item) => !item.ok)) {
            setError("Nenhum modelo conseguiu responder. Tente novamente.");
        }
        setLoading(false);
    }

    return (
        <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-8 px-4 py-10 sm:px-6">
            <header className="space-y-3">
                <h1 className="text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50 sm:text-4xl">
                    Smart Model Router
                </h1>
                <p className="max-w-2xl text-base leading-relaxed text-zinc-600 dark:text-zinc-400">
                    Ative os modelos que quiser comparar. Cada IA selecionada
                    responde à mesma pergunta.
                </p>
                <p className="max-w-2xl text-sm leading-relaxed text-zinc-500">
                    Por trás, um gateway escolhe o provedor de cada modelo e
                    guarda o <code>openrouter/free</code> como reserva: se o
                    modelo pedido falhar, a resposta vem de outro, sem erro na
                    tela.
                </p>
            </header>

            <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-6 dark:border-zinc-800 dark:bg-zinc-950">
                <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                    <div className="space-y-2">
                        <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                            Modelos
                        </p>
                        {loadingModels && (
                            <p className="text-xs text-zinc-500">
                                Carregando modelos da API...
                            </p>
                        )}
                        {modelsError && (
                            <p className="text-xs text-red-600 dark:text-red-300">
                                {modelsError}
                            </p>
                        )}
                        <div className="flex flex-wrap gap-2">
                            {availableModels.map((model) => {
                                const active = selectedModels.includes(model);
                                const full = !active && selectedModels.length >= maxSelected;
                                return (
                                    <button
                                        key={model}
                                        type="button"
                                        onClick={() => toggleModel(model)}
                                        aria-pressed={active}
                                        disabled={full}
                                        title={model}
                                        className={[
                                            "rounded-xl border px-3 py-2 text-left text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40",
                                            active
                                                ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                                                : "border-zinc-300 bg-zinc-50 text-zinc-600 hover:border-zinc-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400",
                                        ].join(" ")}
                                    >
                                        <span className="block">
                                            {shortModelName(model)}
                                        </span>
                                        <span
                                            className={[
                                                "mt-0.5 block text-[10px] font-normal",
                                                active
                                                    ? "text-zinc-300 dark:text-zinc-600"
                                                    : "text-zinc-400",
                                            ].join(" ")}
                                        >
                                            {active ? "ativo" : "inativo"}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                        <p className="text-xs text-zinc-500">
                            {availableModels.length} modelos grátis da
                            OpenRouter agora · {selectedModels.length} de{" "}
                            {maxSelected} selecionados
                        </p>
                    </div>

                    <label
                        htmlFor="question"
                        className="text-sm font-medium text-zinc-700 dark:text-zinc-300"
                    >
                        Sua pergunta
                    </label>
                    <textarea
                        id="question"
                        className="min-h-36 resize-y rounded-xl border border-zinc-300 bg-zinc-50 px-4 py-3 text-sm outline-none transition focus:border-zinc-900 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-900 dark:focus:border-zinc-300 dark:focus:ring-zinc-800"
                        placeholder="Ex.: O que é OpenRouter e por que ele é importante?"
                        value={question}
                        onChange={(e) =>
                            setQuestion(e.target.value.slice(0, MAX_LENGTH))
                        }
                        minLength={MIN_LENGTH}
                        maxLength={MAX_LENGTH}
                        required
                    />
                    <div className="flex items-center justify-between text-xs text-zinc-500">
                        <span>Mínimo de {MIN_LENGTH} caracteres</span>
                        <span>
                            {question.trim().length}/{MAX_LENGTH}
                        </span>
                    </div>
                    <button
                        type="submit"
                        disabled={!canSubmit}
                        className="inline-flex items-center justify-center rounded-xl bg-zinc-900 px-4 py-3 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                    >
                        {loading
                            ? `Consultando ${selectedModels.length} modelo(s)...`
                            : selectedModels.length > 1
                              ? `Perguntar a ${selectedModels.length} IAs`
                              : "Enviar pergunta"}
                    </button>
                </form>
            </section>

            {error && (
                <section
                    role="alert"
                    className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
                >
                    {error}
                </section>
            )}

            {results && results.length > 0 && (
                <section className="grid gap-4">
                    {results.map((result) => (
                        <article
                            key={result.requestedModel}
                            className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-6 dark:border-zinc-800 dark:bg-zinc-950"
                        >
                            <div className="mb-4 flex flex-wrap items-center gap-2">
                                <span className="rounded-full bg-zinc-900 px-3 py-1 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-900">
                                    Pedido: {shortModelName(result.requestedModel)}
                                </span>
                                {result.ok ? (
                                    <>
                                        {result.response.routing.fallbackUsed && (
                                            <span
                                                title="O modelo pedido falhou e a OpenRouter usou o modelo de reserva."
                                                className="rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                                            >
                                                ↪ Fallback acionado
                                            </span>
                                        )}
                                        <span className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                                            ⏱ {(result.response.latencyMs / 1000).toFixed(1)} s
                                        </span>
                                        {result.response.routing
                                            .selectedProvider && (
                                            <span className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                                                Provedor:{" "}
                                                {
                                                    result.response.routing
                                                        .selectedProvider
                                                }
                                                {result.response.routing.openrouter
                                                    ?.endpoints &&
                                                    ` (1 de ${result.response.routing.openrouter.endpoints.total} endpoints)`}
                                            </span>
                                        )}
                                        <span className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                                            Respondeu: {result.response.model}
                                        </span>
                                        {result.response.usage && (
                                            <span className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                                                Tokens:{" "}
                                                {
                                                    result.response.usage
                                                        .promptTokens
                                                }{" "}
                                                in /{" "}
                                                {
                                                    result.response.usage
                                                        .completionTokens
                                                }{" "}
                                                out
                                            </span>
                                        )}
                                    </>
                                ) : (
                                    <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
                                        Falhou
                                    </span>
                                )}
                            </div>

                            {result.ok ? (
                                <div className="space-y-3 break-words text-sm leading-7 text-zinc-800 dark:text-zinc-200 [&_a]:underline [&_code]:rounded [&_code]:bg-zinc-100 [&_code]:px-1 [&_code]:text-[13px] dark:[&_code]:bg-zinc-900 [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:ml-5 [&_ol]:list-decimal [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-zinc-100 [&_pre]:p-3 dark:[&_pre]:bg-zinc-900 [&_strong]:font-semibold [&_ul]:list-disc">
                                    <ReactMarkdown>{result.response.content}</ReactMarkdown>
                                </div>
                            ) : (
                                <p className="text-sm text-red-700 dark:text-red-300">
                                    {result.error}
                                </p>
                            )}
                        </article>
                    ))}
                </section>
            )}
        </div>
    );
}
