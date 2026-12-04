// Selected fields from https://openrouter.ai/api/v1/models, inspected 2026-12-04.
export const publicCatalogSample = {
  data: [
    {
      id: 'qwen/qwen4-35b-a3b',
      name: 'Qwen: Qwen4 35B A3B',
      context_length: 1048576,
      architecture: {
        input_modalities: ['text', 'image', 'video'],
        output_modalities: ['text'],
      },
      pricing: {
        prompt: '0.00000006',
        completion: '0.00000036',
        input_cache_read: '0.000000003',
      },
      top_provider: { context_length: 1048576, max_completion_tokens: 65536 },
      endpoints: [
        '/api/v1/chat/completions',
        '/api/v1/completions',
        '/api/v1/messages',
        '/api/v1/responses',
      ],
    },
    {
      id: '~recursive/flint-latest:free',
      name: 'Recursive: Flint Latest (free)',
      context_length: 262144,
      architecture: { input_modalities: ['text'], output_modalities: ['text'] },
      pricing: { prompt: '0', completion: '0' },
      top_provider: { context_length: 262144, max_completion_tokens: 235929 },
      endpoints: [
        '/api/v1/chat/completions',
        '/api/v1/completions',
        '/api/v1/messages',
        '/api/v1/responses',
      ],
    },
    {
      id: 'recursive/flint-v1.1:free',
      name: 'Recursive: Flint 1.1 (free)',
      context_length: 262144,
      architecture: { input_modalities: ['text'], output_modalities: ['text'] },
      pricing: { prompt: '0', completion: '0' },
      top_provider: { context_length: 262144, max_completion_tokens: 235929 },
      endpoints: [
        '/api/v1/chat/completions',
        '/api/v1/completions',
        '/api/v1/messages',
        '/api/v1/responses',
      ],
    },
    {
      id: 'openrouter/free',
      name: 'Free Models Router',
      context_length: 200000,
      architecture: {
        input_modalities: ['text', 'image'],
        output_modalities: ['text'],
      },
      pricing: { prompt: '0', completion: '0' },
      top_provider: { context_length: null, max_completion_tokens: null },
      endpoints: [
        '/api/v1/chat/completions',
        '/api/v1/completions',
        '/api/v1/messages',
        '/api/v1/responses',
      ],
    },
    {
      id: 'openrouter/bodybuilder',
      name: 'Body Builder (beta)',
      context_length: 128000,
      architecture: { input_modalities: ['text'], output_modalities: ['text'] },
      pricing: { prompt: '-1', completion: '-1' },
      top_provider: { context_length: null, max_completion_tokens: null },
      endpoints: [
        '/api/v1/chat/completions',
        '/api/v1/completions',
        '/api/v1/messages',
        '/api/v1/responses',
      ],
    },
  ],
}
