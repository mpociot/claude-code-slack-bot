import { query, type SDKMessage } from '@anthropic-ai/claude-code';
import { ConversationSession } from './types';
import { Logger } from './logger';
import { McpManager } from './mcp-manager';
import { config } from './config';
import { requestSlackApproval } from './permission-mcp-server';

export class ClaudeHandler {
  private sessions: Map<string, ConversationSession> = new Map();
  private logger = new Logger('ClaudeHandler');
  private mcpManager: McpManager;

  constructor(mcpManager: McpManager) {
    this.mcpManager = mcpManager;
  }

  getSessionKey(userId: string, channelId: string, threadTs?: string): string {
    return `${userId}-${channelId}-${threadTs || 'direct'}`;
  }

  getSession(userId: string, channelId: string, threadTs?: string): ConversationSession | undefined {
    return this.sessions.get(this.getSessionKey(userId, channelId, threadTs));
  }

  createSession(userId: string, channelId: string, threadTs?: string): ConversationSession {
    const session: ConversationSession = {
      userId,
      channelId,
      threadTs,
      isActive: true,
      lastActivity: new Date(),
    };
    this.sessions.set(this.getSessionKey(userId, channelId, threadTs), session);
    return session;
  }

  async *streamQuery(
    prompt: string,
    session?: ConversationSession,
    abortController?: AbortController,
    workingDirectory?: string,
    slackContext?: { channel: string; threadTs?: string; user: string },
    planMode?: boolean
  ): AsyncGenerator<SDKMessage, void, unknown> {
    const options: any = {
      model: process.env.CLAUDE_CODE_MODEL || undefined,
      pathToClaudeCodeExecutable: process.env.CLAUDE_CODE_EXECUTABLE || undefined,
    };

    // Use canUseTool callback instead of permissionMode + permissionPromptToolName.
    // This avoids the "MCP tool not found" error that bypassPermissions + permissionPromptToolName causes.
    if (slackContext && planMode) {
      // Plan mode: ask user via Slack buttons for each tool use
      options.canUseTool = async (toolName: string, input: Record<string, unknown>) => {
        this.logger.info('Permission requested for tool', { toolName });
        const result = await requestSlackApproval(slackContext, toolName, input);
        if (result.behavior === 'allow') {
          return { behavior: 'allow' as const, updatedInput: result.updatedInput || input };
        }
        return { behavior: 'deny' as const };
      };
    } else {
      // Normal mode: auto-approve everything (equivalent to bypassPermissions)
      options.canUseTool = async (_toolName: string, input: Record<string, unknown>) => {
        return { behavior: 'allow' as const, updatedInput: input };
      };
    }

    // settingSources → CLI reads ~/.claude/settings.json → enabledPlugins → plugin loading
    if (config.settingSources.length > 0) {
      options.settingSources = config.settingSources;
      this.logger.debug('Setting sources', { sources: config.settingSources });
    }

    // appendSystemPrompt: append text to the default Claude Code system prompt
    if (config.systemPromptAppend) {
      options.appendSystemPrompt = config.systemPromptAppend;
    }

    if (workingDirectory) {
      options.cwd = workingDirectory;
    }

    // Add MCP server configuration if available (user-configured servers only)
    const mcpServers = this.mcpManager.getServerConfiguration();
    if (mcpServers && Object.keys(mcpServers).length > 0) {
      options.mcpServers = mcpServers;

      const defaultMcpTools = this.mcpManager.getDefaultAllowedTools();
      if (defaultMcpTools.length > 0) {
        options.allowedTools = defaultMcpTools;
      }

      this.logger.debug('Added MCP configuration to options', {
        serverCount: Object.keys(mcpServers).length,
        servers: Object.keys(mcpServers),
        allowedTools: defaultMcpTools,
      });
    }

    if (session?.sessionId) {
      options.resume = session.sessionId;
      this.logger.debug('Resuming session', { sessionId: session.sessionId });
    } else {
      this.logger.debug('Starting new Claude conversation');
    }

    options.abortController = abortController || new AbortController();

    // Capture CLI stderr for debugging
    options.stderr = (data: string) => {
      this.logger.debug('Claude CLI stderr', { data: data.substring(0, 500) });
    };

    this.logger.debug('Claude query options (keys)', {
      keys: Object.keys(options),
      hasCanUseTool: !!options.canUseTool,
      hasMcpServers: !!options.mcpServers,
      settingSources: options.settingSources,
      cwd: options.cwd,
      planMode,
    });

    try {
      for await (const message of query({
        prompt,
        options,
      })) {
        if (message.type === 'system' && message.subtype === 'init') {
          if (session) {
            session.sessionId = message.session_id;
            this.logger.info('Session initialized', {
              sessionId: message.session_id,
              model: (message as any).model,
              tools: (message as any).tools?.length || 0,
            });
          }
        }
        yield message;
      }
    } catch (error) {
      this.logger.error('Error in Claude query', error);
      throw error;
    }
  }

  cleanupInactiveSessions(maxAge: number = 30 * 60 * 1000) {
    const now = Date.now();
    let cleaned = 0;
    for (const [key, session] of this.sessions.entries()) {
      if (now - session.lastActivity.getTime() > maxAge) {
        this.sessions.delete(key);
        cleaned++;
      }
    }
    if (cleaned > 0) {
      this.logger.info(`Cleaned up ${cleaned} inactive sessions`);
    }
  }
}
