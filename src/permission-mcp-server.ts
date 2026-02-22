import { WebClient } from '@slack/web-api';
import { Logger } from './logger';

const logger = new Logger('PermissionHandler');

interface PermissionResponse {
  behavior: 'allow' | 'deny';
  updatedInput?: Record<string, unknown>;
  message?: string;
}

// Shared pending approvals map (accessible from both approval requester and Slack action handler)
const pendingApprovals = new Map<string, {
  resolve: (response: PermissionResponse) => void;
  reject: (error: Error) => void;
}>();

/**
 * Resolve a pending approval request (called by Slack action handlers when user clicks approve/deny)
 */
export function resolveApproval(approvalId: string, approved: boolean, updatedInput?: any): boolean {
  const pending = pendingApprovals.get(approvalId);
  if (pending) {
    pendingApprovals.delete(approvalId);
    pending.resolve({
      behavior: approved ? 'allow' : 'deny',
      updatedInput: updatedInput || undefined,
      message: approved ? 'Approved by user' : 'Denied by user',
    });
    return true;
  }
  return false;
}

/**
 * Send a Slack approval message and wait for user response.
 * Used by the canUseTool callback in plan mode.
 */
export async function requestSlackApproval(
  slackContext: { channel: string; threadTs?: string; user: string },
  toolName: string,
  input: Record<string, unknown>,
): Promise<PermissionResponse> {
  const slack = new WebClient(process.env.SLACK_BOT_TOKEN);
  const { channel, threadTs: thread_ts, user } = slackContext;

  // Generate unique approval ID
  const approvalId = `approval_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

  // Truncate input display to avoid Slack block limits
  const inputStr = JSON.stringify(input, null, 2);
  const displayInput = inputStr.length > 2000 ? inputStr.substring(0, 2000) + '\n...' : inputStr;

  const blocks = [
    {
      type: 'section' as const,
      text: {
        type: 'mrkdwn' as const,
        text: `🔐 *Permission Request*\n\nClaude wants to use the tool: \`${toolName}\`\n\n*Tool Parameters:*\n\`\`\`json\n${displayInput}\n\`\`\``,
      },
    },
    {
      type: 'actions' as const,
      elements: [
        {
          type: 'button' as const,
          text: { type: 'plain_text' as const, text: 'Approve' },
          style: 'primary' as const,
          action_id: 'approve_tool',
          value: approvalId,
        },
        {
          type: 'button' as const,
          text: { type: 'plain_text' as const, text: 'Deny' },
          style: 'danger' as const,
          action_id: 'deny_tool',
          value: approvalId,
        },
      ],
    },
    {
      type: 'context' as const,
      elements: [
        {
          type: 'mrkdwn' as const,
          text: `Requested by: <@${user}> | Tool: ${toolName}`,
        },
      ],
    },
  ];

  try {
    // Send approval request to Slack
    const result = await slack.chat.postMessage({
      channel: channel || user || 'general',
      thread_ts: thread_ts,
      blocks: blocks as any,
      text: `Permission request for ${toolName}`,
    });

    // Wait for user response (with timeout)
    const response = await new Promise<PermissionResponse>((resolve, reject) => {
      pendingApprovals.set(approvalId, { resolve, reject });

      // 5-minute timeout
      setTimeout(() => {
        if (pendingApprovals.has(approvalId)) {
          pendingApprovals.delete(approvalId);
          resolve({
            behavior: 'deny',
            message: 'Permission request timed out',
          });
        }
      }, 5 * 60 * 1000);
    });

    // Update the message to show the result
    if (result.ts) {
      try {
        await slack.chat.update({
          channel: result.channel!,
          ts: result.ts,
          blocks: [
            {
              type: 'section',
              text: {
                type: 'mrkdwn',
                text: `🔐 *Permission Request* - ${response.behavior === 'allow' ? 'Approved' : 'Denied'}\n\nTool: \`${toolName}\``,
              },
            },
            {
              type: 'context',
              elements: [
                {
                  type: 'mrkdwn',
                  text: `${response.behavior === 'allow' ? 'Approved' : 'Denied'} by user | Tool: ${toolName}`,
                },
              ],
            },
          ] as any,
          text: `Permission ${response.behavior === 'allow' ? 'approved' : 'denied'} for ${toolName}`,
        });
      } catch (updateErr) {
        logger.warn('Failed to update permission message', updateErr);
      }
    }

    return response;
  } catch (error) {
    logger.error('Error requesting Slack approval:', error);
    return {
      behavior: 'deny',
      message: 'Error occurred while requesting permission',
    };
  }
}
