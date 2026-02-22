import dotenv from 'dotenv';

dotenv.config({ path: process.env.ENV_FILE || '.env' });

export const config = {
  slack: {
    botToken: process.env.SLACK_BOT_TOKEN!,
    appToken: process.env.SLACK_APP_TOKEN!,
    signingSecret: process.env.SLACK_SIGNING_SECRET!,
  },
  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY!,
  },
  claude: {
    useBedrock: process.env.CLAUDE_CODE_USE_BEDROCK === '1',
    useVertex: process.env.CLAUDE_CODE_USE_VERTEX === '1',
  },
  baseDirectory: process.env.BASE_DIRECTORY || '',
  debug: process.env.DEBUG === 'true' || process.env.NODE_ENV === 'development',
  // Setting sources to load: user (~/.claude/settings.json), project (.claude/settings.json), local (.claude/settings.local.json)
  // CLI reads enabledPlugins from settings.json → plugins are loaded automatically
  // e.g. CLAUDE_SETTING_SOURCES="user,project"
  settingSources: (process.env.CLAUDE_SETTING_SOURCES || 'user,project').split(',').filter(Boolean) as Array<'user' | 'project' | 'local'>,
  // Additional system prompt text appended to the default Claude Code system prompt
  systemPromptAppend: process.env.CLAUDE_SYSTEM_PROMPT_APPEND || '',
  // Bot display name (for welcome messages, customizable per bot instance)
  botDisplayName: process.env.BOT_DISPLAY_NAME || 'Claude Code',
  // Slash command name (different per bot instance, e.g. /cc, /cc2)
  slashCommand: process.env.SLASH_COMMAND || '/cc',
};

export function validateConfig() {
  const required = [
    'SLACK_BOT_TOKEN',
    'SLACK_APP_TOKEN',
    'SLACK_SIGNING_SECRET',
  ];

  const missing = required.filter((key) => !process.env[key]);
  
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
}