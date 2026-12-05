export interface EmbeddingProvider {
  readonly model: string;
  readonly dims: number;
  embed(inputs: string[], options?: { timeoutMs?: number }): Promise<{ vectors: number[][]; tokens: number }>;
}

export class EmbeddingProviderError extends Error {
  constructor(readonly reason: string, readonly status?: number) {
    super(`embedding_provider_${reason}${status ? `_${status}` : ""}`);
  }
}

const BATCH_SIZE = 256;
const BATCH_CHARS = 200_000;

/** OpenAI embeddings over fetch. The key never leaves the Authorization header. */
export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  constructor(
    readonly model: string,
    readonly dims: number,
    private readonly apiKey: string,
    private readonly endpoint = "https://api.openai.com/v1/embeddings",
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async embed(inputs: string[], options: { timeoutMs?: number } = {}) {
    const vectors: number[][] = [];
    let tokens = 0;
    let batch: string[] = [];
    let chars = 0;
    const send = async () => {
      if (!batch.length) return;
      const result = await this.request(batch, options.timeoutMs ?? 30_000);
      vectors.push(...result.vectors);
      tokens += result.tokens;
      batch = [];
      chars = 0;
    };
    for (const input of inputs) {
      if (batch.length >= BATCH_SIZE || (batch.length && chars + input.length > BATCH_CHARS)) await send();
      batch.push(input);
      chars += input.length;
    }
    await send();
    return { vectors, tokens };
  }

  private async request(input: string[], timeoutMs: number) {
    for (let attempt = 0; ; attempt += 1) {
      let response: Response;
      try {
        response = await this.fetchImpl(this.endpoint, {
          method: "POST",
          headers: { authorization: `Bearer ${this.apiKey}`, "content-type": "application/json" },
          body: JSON.stringify({ model: this.model, input, dimensions: this.dims, encoding_format: "float" }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error: any) {
        if (attempt < 2 && error?.name !== "TimeoutError") { await pause(attempt); continue; }
        throw new EmbeddingProviderError(error?.name === "TimeoutError" ? "timeout" : "network");
      }
      if (response.ok) {
        const body = await response.json() as { data?: Array<{ index: number; embedding: number[] }>; usage?: { total_tokens?: number } };
        const data = [...(body.data ?? [])].sort((a, b) => a.index - b.index);
        if (data.length !== input.length || data.some((row) => row.embedding?.length !== this.dims)) {
          throw new EmbeddingProviderError("malformed_response");
        }
        return { vectors: data.map((row) => row.embedding), tokens: Number(body.usage?.total_tokens) || 0 };
      }
      // Bodies are never surfaced: they can echo input text.
      if ((response.status === 429 || response.status >= 500) && attempt < 2) { await pause(attempt); continue; }
      throw new EmbeddingProviderError("http", response.status);
    }
  }
}

function pause(attempt: number) {
  return new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
}
