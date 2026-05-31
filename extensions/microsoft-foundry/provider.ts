import type { ProviderNormalizeResolvedModelContext } from "openclaw/plugin-sdk/core";
import type {
  ModelProviderConfig,
  ProviderPlugin,
} from "openclaw/plugin-sdk/provider-model-shared";
import { apiKeyAuthMethod, entraIdAuthMethod } from "./auth.js";
import { prepareFoundryRuntimeAuth } from "./runtime.js";
import {
  PROVIDER_ID,
  applyFoundryProfileBinding,
  applyFoundryProviderConfig,
  buildFoundryProviderBaseUrl,
  buildFoundryEnvModel,
  buildFoundryEnvProviderConfig,
  extractFoundryEndpoint,
  hasFoundryEnvApiKey,
  isFoundryProviderApi,
  normalizeFoundryEndpoint,
  resolveFoundryModelCapabilities,
  resolveFoundryEnvDeployment,
  resolveFoundryEnvEndpoint,
  resolveFoundryTargetProfileId,
} from "./shared.js";

export function buildMicrosoftFoundryProvider(): ProviderPlugin {
  return {
    id: PROVIDER_ID,
    label: "Microsoft Foundry",
    docsPath: "/providers/models",
    envVars: [
      "AZURE_OPENAI_API_KEY",
      "AZURE_OPENAI_ENDPOINT",
      "AZURE_OPENAI_DEPLOYMENT",
      "AZURE_OPENAI_DEPLOYMENT_NAME",
      "AZURE_OPENAI_API_VERSION",
    ],
    resolveDynamicModel: (ctx) => {
      if (!ctx.provider || ctx.provider !== PROVIDER_ID) {
        return undefined;
      }
      const envModel = buildFoundryEnvModel(ctx.modelId);
      if (!envModel) {
        return undefined;
      }
      const providerConfig = ctx.providerConfig?.baseUrl
        ? ctx.providerConfig
        : buildFoundryEnvProviderConfig(ctx.modelId);
      if (!providerConfig?.baseUrl) {
        return undefined;
      }
      return {
        ...envModel,
        provider: PROVIDER_ID,
        baseUrl: providerConfig.baseUrl,
        headers: { "api-key": process.env.AZURE_OPENAI_API_KEY ?? "" },
      };
    },
    augmentModelCatalog: (ctx) => {
      const deployment = resolveFoundryEnvDeployment(ctx.env);
      const envModel = deployment
        ? buildFoundryEnvModel(deployment, ctx.env)
        : undefined;
      if (!envModel) {
        return [];
      }
      return [
        {
          provider: PROVIDER_ID,
          id: envModel.id,
          name: envModel.name,
          reasoning: envModel.reasoning,
          input: envModel.input,
          contextWindow: envModel.contextWindow,
          compat: envModel.compat,
        },
      ];
    },
    buildUnknownModelHint: (ctx) => {
      if (ctx.provider !== PROVIDER_ID) {
        return undefined;
      }
      if (!resolveFoundryEnvEndpoint(ctx.env)) {
        return "Set AZURE_OPENAI_ENDPOINT to your Azure OpenAI resource endpoint.";
      }
      if (!hasFoundryEnvApiKey(ctx.env)) {
        return "Set AZURE_OPENAI_API_KEY for Microsoft Foundry API-key auth.";
      }
      const deployment = resolveFoundryEnvDeployment(ctx.env);
      if (!deployment) {
        return "Set AZURE_OPENAI_DEPLOYMENT to the Azure OpenAI deployment name, or configure agents.defaults.model.primary as microsoft-foundry/<deployment>.";
      }
      return `Azure OpenAI deployment ${deployment} is configured from env; use microsoft-foundry/${deployment} as the model ref.`;
    },
    auth: [entraIdAuthMethod, apiKeyAuthMethod],
    onModelSelected: async (ctx) => {
      const providerConfig = ctx.config.models?.providers?.[PROVIDER_ID];
      if (
        !providerConfig ||
        !providerConfig.baseUrl?.trim() ||
        !Array.isArray(providerConfig.models) ||
        !ctx.model.startsWith(`${PROVIDER_ID}/`)
      ) {
        return;
      }
      const selectedModelId = ctx.model.slice(`${PROVIDER_ID}/`.length);
      const configuredModels = providerConfig.models ?? [];
      const existingModel = configuredModels.find(
        (model: { id: string }) => model.id === selectedModelId,
      );
      const selectedModelCapabilities = resolveFoundryModelCapabilities(
        selectedModelId,
        existingModel?.name,
        isFoundryProviderApi(existingModel?.api) ? existingModel.api : providerConfig.api,
        existingModel?.input,
      );
      const providerEndpoint = normalizeFoundryEndpoint(providerConfig.baseUrl ?? "");
      // Prefer the persisted per-model API choice from onboarding/discovery so arbitrary
      // deployment aliases (for example prod-primary) do not fall back to name heuristics.
      const selectedModelApi = isFoundryProviderApi(existingModel?.api)
        ? existingModel.api
        : providerConfig.api;
      const nextModels = configuredModels.map((model) => {
        if (model.id !== selectedModelId) {
          return model;
        }
        const nextModel = Object.assign({}, model, {
          name: selectedModelCapabilities.modelName,
          api: selectedModelCapabilities.api,
          input: selectedModelCapabilities.input,
        });
        if (selectedModelCapabilities.compat) {
          nextModel.compat = selectedModelCapabilities.compat;
        }
        return nextModel;
      });
      if (!nextModels.some((model) => model.id === selectedModelId)) {
        nextModels.push({
          id: selectedModelId,
          name: selectedModelCapabilities.modelName,
          api: selectedModelCapabilities.api,
          reasoning: false,
          input: selectedModelCapabilities.input,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 128_000,
          maxTokens: 16_384,
          ...(selectedModelCapabilities.compat ? { compat: selectedModelCapabilities.compat } : {}),
        });
      }
      const nextProviderConfig: ModelProviderConfig = {
        ...providerConfig,
        baseUrl: buildFoundryProviderBaseUrl(
          providerEndpoint,
          selectedModelId,
          selectedModelCapabilities.modelName,
          selectedModelApi,
        ),
        api: selectedModelCapabilities.api,
        models: nextModels,
      };
      const targetProfileId = resolveFoundryTargetProfileId(ctx.config);
      if (targetProfileId) {
        applyFoundryProfileBinding(ctx.config, targetProfileId);
      }
      applyFoundryProviderConfig(ctx.config, nextProviderConfig);
    },
    normalizeResolvedModel: ({ modelId, model }: ProviderNormalizeResolvedModelContext) => {
      const endpoint = extractFoundryEndpoint(model.baseUrl ?? "");
      if (!endpoint) {
        return model;
      }
      const capabilities = resolveFoundryModelCapabilities(
        modelId,
        model.name,
        isFoundryProviderApi(model.api) ? model.api : undefined,
        model.input,
      );
      return {
        ...model,
        name: capabilities.modelName,
        api: capabilities.api,
        input: capabilities.input,
        baseUrl: buildFoundryProviderBaseUrl(
          endpoint,
          modelId,
          capabilities.modelName,
          capabilities.api,
        ),
        ...(capabilities.compat ? { compat: capabilities.compat } : {}),
      };
    },
    prepareRuntimeAuth: prepareFoundryRuntimeAuth,
  };
}
