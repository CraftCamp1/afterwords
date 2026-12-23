import type { EngineStatus } from '../api/types'

export interface GuideStep {
  text: string
  /** The page the step is done on. The desktop window opens only the hosts in src-tauri/src/pages.rs. */
  page?: { label: string; url: string }
}

export interface Guide {
  title: string
  steps: readonly GuideStep[]
  note?: string
}

export interface Service {
  name: string
  url: string
  /** What sets it apart, for someone choosing between the services. */
  about: string
  guide: Guide
}

const KEY_TITLE = 'How to get a key, step by step'
const PASTE: GuideStep = { text: 'Copy the key at once, since it is shown only this one time. Paste it below and choose Save key.' }

// The steps and names of buttons were checked against each service's own help pages in December 2026.
export const CLAUDE_GUIDE: Guide = {
  title: KEY_TITLE,
  steps: [
    {
      text: 'Sign in to the Claude Console, or make an account. This is not the same as a Claude subscription: use of the API is paid for by itself.',
      page: { label: 'Open the Claude Console', url: 'https://platform.claude.com/' },
    },
    {
      text: 'Choose Buy credits. The smallest amount is 5 US dollars.',
      page: { label: 'Open Billing', url: 'https://platform.claude.com/spending/billing' },
    },
    {
      text: 'Set a monthly spend limit, so that a mistake or a lost key can never cost more than that.',
      page: { label: 'Open Spend limits', url: 'https://platform.claude.com/spending/spend-limits' },
    },
    {
      text: 'Choose Create key and give it a name, such as AfterWords. If you are asked where you will use it, choose Somewhere else. Under Scope, choose a workspace and not Organization.',
      page: { label: 'Open API keys', url: 'https://platform.claude.com/keys/api-keys' },
    },
    PASTE,
  ],
}

export const OLLAMA_GUIDE: Guide = {
  title: 'How to set up Ollama, step by step',
  steps: [
    {
      text: 'Download Ollama and install it. It is free and needs no account.',
      page: { label: 'Open the download page', url: 'https://ollama.com/download/windows' },
    },
    {
      text: 'Open Ollama, choose the model qwen3:14b in the list next to the message field, and send it any message. That downloads the model, about 9 GB.',
    },
    { text: 'Leave Ollama running, come back here and choose Check again. Then pick the model below.' },
  ],
  note: 'The model runs on your own PC, so the speed depends on it. Without a good graphics card a summary can take many minutes.',
}

export const SERVICES: readonly Service[] = [
  {
    name: 'OpenAI',
    url: 'https://api.openai.com/v1',
    about: 'The company behind ChatGPT.',
    guide: {
      title: KEY_TITLE,
      steps: [
        {
          text: 'Sign in to the OpenAI Platform, or make an account. This is not the same as a ChatGPT plan: use of the API is paid for by itself.',
          page: { label: 'Open the OpenAI Platform', url: 'https://platform.openai.com/' },
        },
        {
          text: 'Add credit under Billing. The smallest amount is 5 US dollars.',
          page: { label: 'Open Billing', url: 'https://platform.openai.com/settings/organization/billing' },
        },
        {
          text: 'Choose Create new secret key and give it a name, such as AfterWords.',
          page: { label: 'Open API keys', url: 'https://platform.openai.com/api-keys' },
        },
        PASTE,
      ],
      note: "To cap what it can cost, set a monthly budget under Limits in the project's settings there.",
    },
  },
  {
    name: 'OpenRouter',
    url: 'https://openrouter.ai/api/v1',
    about: 'One account for models from many companies. The text goes through OpenRouter to the company behind the model you pick.',
    guide: {
      title: KEY_TITLE,
      steps: [
        {
          text: 'Sign in to OpenRouter, or make an account, and add credit.',
          page: { label: 'Open Credits', url: 'https://openrouter.ai/settings/credits' },
        },
        {
          text: 'Choose Create and give the key a name, such as AfterWords. Fill in a credit limit that resets each month, so that a lost key can never cost more than that.',
          page: { label: 'Open Keys', url: 'https://openrouter.ai/settings/keys' },
        },
        PASTE,
      ],
    },
  },
  {
    name: 'Groq',
    url: 'https://api.groq.com/openai/v1',
    about: 'Fast answers from open models. The free plan is enough for short meetings only.',
    guide: {
      title: KEY_TITLE,
      steps: [
        {
          text: 'Sign in to the Groq Console, or make an account.',
          page: { label: 'Open the Groq Console', url: 'https://console.groq.com/' },
        },
        {
          text: 'For longer meetings, add a card under Billing. The free plan refuses texts that are over its limit per minute.',
          page: { label: 'Open Billing', url: 'https://console.groq.com/settings/billing' },
        },
        {
          text: 'Choose Create API Key and give it a name, such as AfterWords.',
          page: { label: 'Open API keys', url: 'https://console.groq.com/keys' },
        },
        PASTE,
      ],
    },
  },
  {
    name: 'Mistral',
    url: 'https://api.mistral.ai/v1',
    about: 'A European company.',
    guide: {
      title: KEY_TITLE,
      steps: [
        {
          text: 'Sign in to Mistral, or make an account. Buy credits and turn on pay as you go: the free mode does not include use from other apps.',
          page: { label: 'Open Subscription', url: 'https://admin.mistral.ai/subscription' },
        },
        {
          text: 'Set a spending limit with Add limit, so that a lost key can never cost more than that.',
          page: { label: 'Open Spending limits', url: 'https://admin.mistral.ai/organization/spending-limits' },
        },
        {
          text: 'Choose New key and give it a name, such as AfterWords.',
          page: { label: 'Open API keys', url: 'https://console.mistral.ai/api-keys' },
        },
        PASTE,
      ],
    },
  },
  {
    name: 'LM Studio',
    url: 'http://localhost:1234/v1',
    about: 'Runs on this PC, so nothing is sent anywhere. Free, and needs no key.',
    guide: {
      title: 'How to set up LM Studio, step by step',
      steps: [
        {
          text: 'Download LM Studio and install it. It is free.',
          page: { label: 'Open LM Studio', url: 'https://lmstudio.ai/' },
        },
        { text: 'In LM Studio, search for a model and download it. LM Studio says which ones suit your PC.' },
        { text: 'In LM Studio, open the Developer tab and turn on Start server.' },
        { text: 'Come back here and choose Check again. Then pick the model below.' },
      ],
    },
  },
]

export function findService(status: EngineStatus): Service | undefined {
  return SERVICES.find((s) => s.url === status.base_url)
}
