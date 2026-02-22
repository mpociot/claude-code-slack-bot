# Claude Code Slack Bot

A Slack bot that integrates with the [Claude Code SDK](https://docs.anthropic.com/en/docs/claude-code/sdk) to provide AI-powered coding assistance directly in your Slack workspace.

## Features

- Direct message and channel support
- Thread-based conversation context
- Streaming responses with real-time updates
- File and image upload analysis
- Working directory management per channel/thread
- MCP server integration
- Claude Code settings and plugin support
- Tool approval mode via Slack buttons
- Configurable slash commands
- Multiple bot instances from a single codebase

## Prerequisites

- Node.js 18+
- A Slack workspace where you can install apps
- [Claude Code](https://docs.anthropic.com/en/docs/claude-code) installed

## Setup

### 1. Clone and Install

```bash
git clone <your-repo>
cd claude-code-slack-bot
npm install
```

### 2. Create Slack App

#### Option A: Using App Manifest (Recommended)
1. Go to [api.slack.com/apps](https://api.slack.com/apps) and click "Create New App"
2. Choose "From an app manifest"
3. Select your workspace
4. Paste the contents of `slack-app-manifest.json` (or `slack-app-manifest.yaml`)
5. Review and create the app

#### Option B: Manual Configuration
1. Go to [api.slack.com/apps](https://api.slack.com/apps) and create a new app
2. Choose "From scratch" and give your app a name
3. Select the workspace where you want to install it

### 3. Configure Slack App

#### Generate Tokens
1. Go to "OAuth & Permissions" and install the app to your workspace
2. Copy the "Bot User OAuth Token" (starts with `xoxb-`)
3. Go to "Basic Information" > "App-Level Tokens"
4. Generate a token with `connections:write` scope
5. Copy the token (starts with `xapp-`)

#### Get Signing Secret
1. Go to "Basic Information"
2. Copy the "Signing Secret"

### 4. Configure Environment

```bash
cp .env.example .env
```

Edit `.env` with your credentials:
```env
SLACK_BOT_TOKEN=xoxb-your-bot-token
SLACK_APP_TOKEN=xapp-your-app-token
SLACK_SIGNING_SECRET=your-signing-secret
```

### 5. Run the Bot

```bash
# Development mode (with auto-reload)
npm run dev

# Production mode
npm run build
npm run prod
```

## Usage

### Working Directory

Set a working directory to tell Claude where your project files are:

```
cwd /path/to/your/project
```

If `BASE_DIRECTORY` is configured, you can use relative paths:

```
cwd my-project
```

Check the current directory with `cwd` or `get directory`.

**Scope:** Working directories can be set per DM, per channel, or per thread. Threads override the channel default.

### Messaging

- **Direct Messages**: Send a message directly to the bot
- **Channels**: Mention the bot (`@ClaudeBot help me with this code`)
- **Threads**: Reply in a thread to maintain conversation context

When the bot is added to a channel, it will prompt for a default working directory.

### File Uploads

Upload files (images, code, text, PDFs) to any conversation. Claude will analyze the content and respond accordingly. Files are temporarily downloaded and cleaned up after processing.

### MCP Servers

Extend Claude's capabilities with [MCP servers](https://modelcontextprotocol.io/):

```bash
cp mcp-servers.example.json mcp-servers.json
```

Configure servers in `mcp-servers.json`:
```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/path/to/files"]
    }
  }
}
```

Use `mcp` to view configured servers, or `mcp reload` to reload the configuration.

### Tool Approval Mode

By default, the bot auto-approves all tool executions. Prefix a message with `plan` to enable interactive approval -- the bot will send Slack buttons for each tool use, allowing you to approve or deny individually.

### Slash Commands

The bot registers a configurable slash command (default: `/cc`):

```
/cc help me write a function to parse CSV files
```

Register the command in your Slack app manifest under `features.slash_commands`.

## Claude Code Settings & Plugins

The bot uses the Claude Code SDK's `settingSources` option to load settings files, so plugins and configurations from your Claude Code setup work through the Slack bot automatically.

Configure which settings files to load:

```env
CLAUDE_SETTING_SOURCES=user,project
```

| Source | Path | Description |
|--------|------|-------------|
| `user` | `~/.claude/settings.json` | Global user settings |
| `project` | `.claude/settings.json` | Project-level settings |
| `local` | `.claude/settings.local.json` | Local overrides (gitignored) |

## Running Multiple Instances

Run multiple bot instances from the same codebase using the `ENV_FILE` environment variable:

```bash
# Default instance (uses .env)
npm run dev

# Second instance (uses .env.bot2)
ENV_FILE=.env.bot2 npm run dev
```

Each instance needs its own Slack app credentials. Use `BOT_DISPLAY_NAME` and `SLASH_COMMAND` to differentiate instances.

## Configuration

### Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `SLACK_BOT_TOKEN` | Yes | - | Bot User OAuth Token (`xoxb-...`) |
| `SLACK_APP_TOKEN` | Yes | - | App-Level Token (`xapp-...`) |
| `SLACK_SIGNING_SECRET` | Yes | - | Slack signing secret |
| `ANTHROPIC_API_KEY` | No | - | API key (not needed with Claude subscription) |
| `ENV_FILE` | No | `.env` | Path to env file for multi-instance support |
| `BASE_DIRECTORY` | No | - | Base directory for relative project paths |
| `CLAUDE_CODE_MODEL` | No | - | Override Claude model |
| `CLAUDE_CODE_EXECUTABLE` | No | `claude` | Path to Claude Code executable |
| `CLAUDE_SETTING_SOURCES` | No | `user,project` | Comma-separated list of settings sources |
| `CLAUDE_SYSTEM_PROMPT_APPEND` | No | - | Text appended to Claude's system prompt |
| `BOT_DISPLAY_NAME` | No | `Claude Code` | Bot display name |
| `SLASH_COMMAND` | No | `/cc` | Slash command name |
| `CLAUDE_CODE_USE_BEDROCK` | No | - | Set to `1` for AWS Bedrock |
| `CLAUDE_CODE_USE_VERTEX` | No | - | Set to `1` for Google Vertex AI |
| `DEBUG` | No | `false` | Enable debug logging |

## Development

```bash
npm run dev       # Development mode with hot reload
npm run build     # Build TypeScript to JavaScript
npm start         # Run compiled JavaScript
npm run prod      # Build and run production
```

### Project Structure
```
src/
├── index.ts                      # Application entry point
├── config.ts                     # Configuration management
├── types.ts                      # TypeScript type definitions
├── claude-handler.ts             # Claude Code SDK integration
├── slack-handler.ts              # Slack event handling
├── working-directory-manager.ts  # Working directory management
├── permission-mcp-server.ts      # Tool approval via Slack buttons
├── file-handler.ts               # File upload processing
├── todo-manager.ts               # Task list management
├── mcp-manager.ts                # MCP server configuration
└── logger.ts                     # Logging utility
```

Enable debug logging with `DEBUG=true` in your `.env` file.

## Slack App Permissions

### Required OAuth Scopes

```
app_mentions:read, channels:history, channels:read, groups:read, mpim:read,
chat:write, chat:write.public, im:history, im:read, im:write,
users:read, reactions:read, reactions:write, files:read
```

### Required Event Subscriptions

- `app_mention` - When the bot is mentioned
- `message.im` - Direct messages
- `member_joined_channel` - When bot is added to channels

Interactivity must be enabled for tool approval buttons. Socket Mode handles all event and interaction payloads.

## Troubleshooting

- **Bot not responding**: Verify environment variables, ensure the bot is invited to the channel, and check that Socket Mode is enabled.
- **Authentication errors**: Check that Slack tokens haven't expired and API keys are valid.
- **Formatting issues**: The bot converts markdown to Slack formatting. Some complex formatting may not translate perfectly.

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

MIT
