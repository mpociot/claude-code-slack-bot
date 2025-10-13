# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# Claude Code Slack Bot

A TypeScript-based Slack bot that integrates with the Claude Code SDK to provide AI-powered coding assistance directly within Slack workspaces.

#CCSB-WINDOWS-SUPPORT Branch

This branch has been forked on main (https://github.com/mpociot/claude-code-slack-bot) for the express and exclusive purpose of providing native Windows support to this tool.  Care should be taken to ensure that it can be merged back into main.  Code changes should be minimized and isolated as much as possible.  No architectural changes should be made to this branch.

### Windows Support

The Claude Code SDK now works correctly on Windows, but the package includes a preinstall script that still blocks Windows installations. To work around this:
- `.npmrc` file added with `ignore-scripts=true` to skip the outdated platform check
- No code changes required - the bot works natively on Windows once installed
- This workaround can be removed once the upstream SDK updates its preinstall check 

## Build and Development Commands

```bash
# Install dependencies
npm install

# Development mode (with hot reload using tsx watch)
npm run dev

# Build TypeScript to JavaScript (output to ./dist)
npm run build

# Run compiled production build
npm run prod

# Direct run with tsx (no compilation)
npm start
```

## High-Level Architecture

### Core Data Flow

1. **Slack Event → SlackHandler → ClaudeHandler → Claude Code SDK**
   - Slack events (messages, mentions, file uploads) are received via Socket Mode
   - SlackHandler processes events, manages working directories, and formats responses
   - ClaudeHandler manages sessions and interfaces with the Claude Code SDK
   - SDK responses are streamed back and formatted for Slack

2. **Session Management**
   - Each conversation has a unique session key: `${userId}-${channelId}-${threadTs || 'direct'}`
   - Sessions persist across messages within the same thread/DM
   - Inactive sessions are cleaned up every 5 minutes (default 30 min max age)
   - Session IDs from Claude SDK are stored for resuming conversations

3. **Working Directory Resolution Hierarchy**
   - Thread-specific directory (if set) → Channel default (if set) → DM-specific (if set)
   - Base directory (from `BASE_DIRECTORY` env var) enables relative paths
   - Resolution order: absolute paths → base-relative paths → cwd-relative paths
   - Working directories are required before Claude can process requests

### Key Architectural Patterns

#### Message Processing Pipeline (slack-handler.ts:52-400)

1. **File Processing**: Downloads and processes uploaded files (images saved to temp, text embedded)
2. **Command Parsing**: Checks for special commands (cwd, mcp, get directory)
3. **Working Directory Validation**: Ensures working directory is set before processing
4. **Session Management**: Gets or creates session for the conversation
5. **Streaming Response**: Streams Claude SDK responses with real-time updates
6. **Tool Formatting**: Formats tool uses (Edit, Write, Read, Bash) for Slack display
7. **Todo Management**: Updates task lists in-place using message updates
8. **Status Reactions**: Updates emoji reactions on original message to show progress
9. **Cleanup**: Removes temporary files and schedules session cleanup

#### Tool Use Formatting

Tool uses are detected in `assistant` messages and formatted for Slack:
- **Edit/MultiEdit**: Shows diff-style formatting with old/new strings
- **Write**: Shows file path and content preview (truncated to 300 chars)
- **Read**: Shows simple "Reading file" message
- **Bash**: Shows command in code block
- **TodoWrite**: Special handling - updates a single persistent message instead of creating new messages

#### Todo List Management

- Todos are tracked per session ID (not per session key)
- TodoManager detects "significant changes" before updating (status changes, count changes)
- Single todo message per session, updated in-place to avoid spam
- Progress shown with emoji reactions on original user message (🤔→⚙️→🔄→✅)
- Todo messages cleaned up 5 minutes after session ends

#### MCP Server Integration

- Configuration loaded from `mcp-servers.json` at startup
- Supports stdio, SSE, and HTTP server types
- All MCP tools allowed by default with pattern: `mcp__serverName__toolName`
- Can reload configuration at runtime with "mcp reload" command
- Special permission prompt MCP server for Slack-based approval workflow

#### Permission Prompt MCP Server (permission-mcp-server.ts)

- Dynamically added to Claude SDK options when Slack context is available
- Provides `mcp__permission-prompt__permission_prompt` tool
- Creates interactive Slack message with Approve/Deny buttons
- Uses promise-based approval flow with 5-minute timeout
- Button clicks handled in slack-handler.ts:753-778

### Critical Implementation Details

#### Working Directory Manager (working-directory-manager.ts)

- Uses Map to store configs with composite keys
- Key format: `${channelId}-${threadTs}` for threads, `${channelId}-${userId}` for DMs, `${channelId}` for channels
- `resolveDirectory()` checks absolute → base-relative → cwd-relative in order
- Validates directories exist and are actually directories before setting

#### File Handler (file-handler.ts)

- Downloads files using Slack's private download URLs with bot token auth
- Saves to temp directory: `os.tmpdir()/slack-file-${timestamp}-${filename}`
- Text files embedded in prompt (truncated to 10KB), images passed as file paths
- 50MB file size limit enforced
- Cleanup must be called explicitly after processing

#### Claude Handler Integration (claude-handler.ts:35-131)

Key SDK options passed to `query()`:
- `outputFormat: 'stream-json'` - enables streaming responses
- `permissionMode: 'default'` or `'bypassPermissions'` - based on Slack context
- `cwd: workingDirectory` - sets working directory for file operations
- `mcpServers: { ...config, ...permissionServer }` - combines MCP servers with permission prompt
- `allowedTools: [...defaultMcpTools, 'mcp__permission-prompt']` - allows all MCP tools
- `resume: sessionId` - resumes existing session or starts new one

#### Session vs SessionKey Distinction

- **SessionKey**: Client-side identifier (`userId-channelId-threadTs`) for tracking conversations
- **SessionId**: Claude SDK identifier (UUID) for resuming conversations
- SessionKey maps to ConversationSession which contains sessionId
- Must use sessionId from SDK for resume, not sessionKey

### Environment Variables

Required:
- `SLACK_BOT_TOKEN` - Bot user OAuth token (xoxb-)
- `SLACK_APP_TOKEN` - App-level token for Socket Mode (xapp-)
- `SLACK_SIGNING_SECRET` - For request verification

Optional:
- `ANTHROPIC_API_KEY` - If not using Bedrock/Vertex
- `CLAUDE_CODE_USE_BEDROCK=1` - Use AWS Bedrock
- `CLAUDE_CODE_USE_VERTEX=1` - Use Google Vertex AI
- `BASE_DIRECTORY` - Base directory for relative path resolution
- `DEBUG=true` - Enable debug logging

### Slack Event Handlers (slack-handler.ts:715-785)

1. **message**: Direct messages (subtype undefined)
2. **app_mention**: Channel mentions (strips @mention from text)
3. **message (file_share)**: File uploads in threads
4. **member_joined_channel**: Bot added to channel (sends welcome message)
5. **approve_tool/deny_tool**: Button clicks for permission prompts

### Message Formatting

- Append-only message strategy (each response is a new message)
- Status message (`🤔 Thinking...` → `⚙️ Working...` → `✅ Task completed`) updated in-place
- Markdown conversion: ``` code blocks preserved, `inline code` preserved, **bold** → *bold*, __underline__ → _italic_
- Tool uses formatted with emoji prefixes (📝 Edit, 📄 Write, 👁️ Read, 🖥️ Bash, 🔧 Generic)

### TypeScript Configuration

- Target: ES2020, Module: CommonJS
- Strict mode enabled
- Output to ./dist, source in ./src
- Source maps enabled for debugging
- JSON modules resolved for mcp-servers.json import

## Testing and Debugging

- Use `DEBUG=true` to enable detailed logging
- Check logs for session management, MCP server loading, and message processing
- Slack event logs show incoming events with truncated message content
- Claude SDK logs show options passed, session IDs, and streaming messages
