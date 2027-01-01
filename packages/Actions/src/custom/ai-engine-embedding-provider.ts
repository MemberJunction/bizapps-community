import type { UserInfo } from '@memberjunction/core';
import type { MJAIModelEntityExtended } from '@memberjunction/ai-core-plus';
import { AIEngine } from '@memberjunction/aiengine';
import {
  CommunityEmbeddingPersonalizationService,
  DeterministicSemanticEmbeddingProvider,
  NormalizeVector,
  type ICommunityEmbeddingProvider,
} from '@mj-biz-apps/community-core';

/** Identifies whether embeddings came from a live `AIEngine` / configured provider or the offline deterministic fallback. */
export type CommunityEmbeddingSource = 'ai-engine' | 'deterministic-fallback';

/**
 * Minimal model metadata required to invoke an `AIEngine` embedding model, derived directly from
 * `MJAIModelEntityExtended` so any field rename/mismatch fails at compile time.
 */
export type AIEngineEmbeddingModelLike = Pick<
  MJAIModelEntityExtended,
  'ID' | 'Name' | 'AIModelType' | 'IsActive' | 'PowerRank' | 'DriverClass'
>;

/** Minimal embedding vector result shape returned by `AIEngine`. */
export interface AIEngineEmbeddingResultLike {
  readonly vector: ReadonlyArray<number>;
}

/** Narrow structural interface over `AIEngine.Instance` so callers and unit tests can inject mocks without global mutation. */
export interface AIEngineEmbeddingClientLike {
  readonly EmbeddingModelTypeName?: string;
  readonly DefaultLocalEmbeddingModel: AIEngineEmbeddingModelLike | null;
  readonly Models?: ReadonlyArray<AIEngineEmbeddingModelLike>;
  Config?(forceRefresh?: boolean, contextUser?: UserInfo): Promise<void>;
  EmbedTextLocal(
    text: string,
    options?: { inputType?: 'query' | 'document' },
  ): Promise<{ result: AIEngineEmbeddingResultLike; model: AIEngineEmbeddingModelLike } | null>;
  EmbedText?(
    model: AIEngineEmbeddingModelLike,
    text: string,
    apiKey?: string,
    options?: { inputType?: 'query' | 'document' },
  ): Promise<AIEngineEmbeddingResultLike | null>;
}

/** Options controlling how {@link ResolveCommunityEmbeddingProvider} selects a live or fallback embedding provider. */
export interface ResolveCommunityEmbeddingProviderOptions {
  contextUser?: UserInfo;
  /** Optional injected `AIEngine`-compatible client (defaults to `AIEngine.Instance`). */
  aiEngine?: AIEngineEmbeddingClientLike | null;
  /** When `false`, explicitly bypasses `AIEngine` and uses the deterministic offline provider. Defaults to `true`. */
  preferAIEngine?: boolean;
  /** Input hint passed to `AIEngine` embedding calls. Defaults to `'document'`. */
  inputType?: 'query' | 'document';
}

/** Result returned by {@link ResolveCommunityEmbeddingProvider}. */
export interface ResolvedCommunityEmbeddingProvider {
  provider: ICommunityEmbeddingProvider;
  embeddingSource: CommunityEmbeddingSource;
  modelName: string | null;
}

function isUsableVector(vector: ReadonlyArray<number> | null | undefined): vector is ReadonlyArray<number> {
  return Array.isArray(vector) && vector.length > 0 && vector.some((v) => Number.isFinite(v) && Math.abs(v) > 1e-9);
}

/**
 * Adapts a live `AIEngine` embedding model client to {@link ICommunityEmbeddingProvider}.
 *
 * Never substitutes deterministic fallback vectors per call: any failure or empty vector throws
 * so callers rerun the entire operation in a single consistent vector space and fallback vectors
 * are never cached under the `AIEngine:<modelName>` cache key.
 */
export class AIEngineCommunityEmbeddingProvider implements ICommunityEmbeddingProvider {
  public readonly Name: string;
  private _dimensions = 384;
  private readonly _client: AIEngineEmbeddingClientLike;
  private readonly _mode: 'local' | 'model';
  private readonly _model: AIEngineEmbeddingModelLike;
  private readonly _inputType: 'query' | 'document';

  public constructor(params: {
    client: AIEngineEmbeddingClientLike;
    mode: 'local' | 'model';
    model: AIEngineEmbeddingModelLike;
    inputType?: 'query' | 'document';
  }) {
    this._client = params.client;
    this._mode = params.mode;
    this._model = params.model;
    this._inputType = params.inputType ?? 'document';
    this.Name = `AIEngine:${params.model.Name}`;
  }

  public get Dimensions(): number {
    return this._dimensions;
  }

  public get ModelName(): string {
    return this._model.Name;
  }

  public async EmbedText(text: string): Promise<number[]> {
    const trimmed = text.trim();
    if (!trimmed) {
      return [];
    }

    const vector = await this.invokeAIEngine(trimmed);
    if (!isUsableVector(vector)) {
      throw new Error(`AIEngine embedding model "${this._model.Name}" returned an empty or invalid vector.`);
    }
    this._dimensions = vector.length;
    return NormalizeVector(vector);
  }

  public async EmbedBatch(texts: ReadonlyArray<string>): Promise<number[][]> {
    const out: number[][] = [];
    for (const text of texts) {
      out.push(await this.EmbedText(text));
    }
    return out;
  }

  private async invokeAIEngine(text: string): Promise<ReadonlyArray<number> | null> {
    if (this._mode === 'local') {
      const response = await this._client.EmbedTextLocal(text, { inputType: this._inputType });
      return response?.result?.vector ?? null;
    }
    if (typeof this._client.EmbedText === 'function') {
      const response = await this._client.EmbedText(this._model, text, undefined, { inputType: this._inputType });
      return response?.vector ?? null;
    }
    return null;
  }
}

function getDefaultAIEngineClient(): AIEngineEmbeddingClientLike | null {
  try {
    return AIEngine.Instance;
  } catch {
    return null;
  }
}

function pickHostedEmbeddingModel(client: AIEngineEmbeddingClientLike): AIEngineEmbeddingModelLike | null {
  if (!Array.isArray(client.Models) || typeof client.EmbedText !== 'function') {
    return null;
  }
  const typeName = (client.EmbeddingModelTypeName ?? 'Embeddings').trim().toLowerCase();
  const candidates = client.Models.filter((model) => {
    const modelType = model.AIModelType?.trim().toLowerCase() ?? '';
    return model.IsActive === true && modelType === typeName;
  });
  if (candidates.length === 0) {
    return null;
  }
  candidates.sort((a, b) => (b.PowerRank ?? 0) - (a.PowerRank ?? 0));
  return candidates[0];
}

/**
 * Resolves the active embedding provider for BizApps Community AI actions.
 *
 * Precedence:
 * 1. An explicitly configured non-default provider installed on `CommunityEmbeddingPersonalizationService.Instance`
 *    (reported as `'ai-engine'`).
 * 2. Live `AIEngine` embedding model (`DefaultLocalEmbeddingModel` first, then active hosted `Embeddings` model)
 *    when `preferAIEngine !== false` and configured (reported as `'ai-engine'`).
 * 3. Deterministic zero-key offline fallback ({@link DeterministicSemanticEmbeddingProvider}),
 *    reported as `'deterministic-fallback'`.
 */
export async function ResolveCommunityEmbeddingProvider(
  options?: ResolveCommunityEmbeddingProviderOptions,
): Promise<ResolvedCommunityEmbeddingProvider> {
  const active = CommunityEmbeddingPersonalizationService.Instance.GetEmbeddingProvider();
  if (!(active instanceof DeterministicSemanticEmbeddingProvider)) {
    return {
      provider: active,
      embeddingSource: 'ai-engine',
      modelName: active.Name,
    };
  }

  if (options?.preferAIEngine === false) {
    return {
      provider: active,
      embeddingSource: 'deterministic-fallback',
      modelName: null,
    };
  }

  const client = options?.aiEngine !== undefined ? options.aiEngine : getDefaultAIEngineClient();
  if (client) {
    try {
      if (!client.DefaultLocalEmbeddingModel && options?.contextUser && typeof client.Config === 'function') {
        await client.Config(false, options.contextUser);
      }

      if (client.DefaultLocalEmbeddingModel) {
        return {
          provider: new AIEngineCommunityEmbeddingProvider({
            client,
            mode: 'local',
            model: client.DefaultLocalEmbeddingModel,
            inputType: options?.inputType,
          }),
          embeddingSource: 'ai-engine',
          modelName: client.DefaultLocalEmbeddingModel.Name,
        };
      }

      const hostedModel = pickHostedEmbeddingModel(client);
      if (hostedModel) {
        return {
          provider: new AIEngineCommunityEmbeddingProvider({
            client,
            mode: 'model',
            model: hostedModel,
            inputType: options?.inputType,
          }),
          embeddingSource: 'ai-engine',
          modelName: hostedModel.Name,
        };
      }
    } catch {
      // Offline / unconfigured AIEngine falls back cleanly to deterministic vectors below.
    }
  }

  return {
    provider: active,
    embeddingSource: 'deterministic-fallback',
    modelName: null,
  };
}
