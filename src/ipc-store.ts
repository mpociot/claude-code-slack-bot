import { ChildProcess } from 'child_process';
import { Logger } from './logger';
import { StderrLogger } from './stderr-logger';

export interface PermissionResponse {
  behavior: 'allow' | 'deny';
  updatedInput?: any;
  message?: string;
}

export interface PendingApproval {
  tool_name: string;
  input: any;
  channel?: string;
  thread_ts?: string;
  user?: string;
  created_at: number;
  expires_at: number;
}

export interface IPCMessage {
  type: 'pending_approval' | 'permission_response' | 'approval_expired';
  approvalId: string;
  data?: PendingApproval | PermissionResponse;
}

/**
 * IPC-based communication between parent process (Slack Handler)
 * and child process (Permission MCP Server).
 * 
 * This replaces the filesystem polling approach with native Node.js IPC
 * for instant, zero-latency communication between processes.
 */
export class IPCStore {
  private pendingApprovals = new Map<string, {
    resolve: (response: PermissionResponse) => void;
    reject: (error: Error) => void;
    timeout: NodeJS.Timeout;
  }>();
  
  private childProcess: ChildProcess | null = null;
  private logger: Logger | StderrLogger;
  private isParent: boolean;

  constructor(isParent: boolean = true) {
    this.isParent = isParent;
    this.logger = isParent ? new Logger('IPCStore') : new StderrLogger('IPCStore');
    
    if (!isParent) {
      this.setupChildListeners();
    }
  }

  /**
   * Parent process: Set the child process reference to send messages to
   */
  setChildProcess(childProcess: ChildProcess) {
    if (!this.isParent) {
      throw new Error('Cannot set child process from child process');
    }
    
    this.childProcess = childProcess;
    this.setupParentListeners();
    this.logger.info('Child process registered for IPC communication');
  }

  /**
   * Parent process: Setup listeners for messages from child
   */
  private setupParentListeners() {
    if (!this.childProcess) return;

    this.childProcess.on('message', (message: IPCMessage) => {
      this.logger.debug('Received IPC message from child', { type: message.type, approvalId: message.approvalId });
      
      if (message.type === 'pending_approval') {
        // Child is notifying parent about a new pending approval
        // This is mainly for logging/monitoring purposes
        this.logger.info('New pending approval registered', { 
          approvalId: message.approvalId,
          toolName: (message.data as PendingApproval)?.tool_name
        });
      }
    });

    this.childProcess.on('error', (error) => {
      this.logger.error('Child process error', error);
    });

    this.childProcess.on('exit', (code, signal) => {
      this.logger.info('Child process exited', { code, signal });
      this.childProcess = null;
      
      // Reject all pending approvals
      for (const [approvalId, pending] of this.pendingApprovals.entries()) {
        clearTimeout(pending.timeout);
        pending.reject(new Error('Child process terminated'));
        this.pendingApprovals.delete(approvalId);
      }
    });
  }

  /**
   * Child process: Setup listeners for messages from parent
   */
  private setupChildListeners() {
    if (!process.send) {
      this.logger.warn('No IPC channel available - process.send is undefined');
      return;
    }

    process.on('message', (message: IPCMessage) => {
      this.logger.debug('Received IPC message from parent', { type: message.type, approvalId: message.approvalId });
      
      if (message.type === 'permission_response') {
        // Parent is sending a permission response
        const pending = this.pendingApprovals.get(message.approvalId);
        if (pending) {
          clearTimeout(pending.timeout);
          pending.resolve(message.data as PermissionResponse);
          this.pendingApprovals.delete(message.approvalId);
          
          this.logger.info('Permission response received', {
            approvalId: message.approvalId,
            behavior: (message.data as PermissionResponse)?.behavior
          });
        } else {
          this.logger.warn('Received response for unknown approval', { approvalId: message.approvalId });
        }
      }
    });
  }

  /**
   * Child process: Store pending approval and notify parent
   */
  async storePendingApproval(approvalId: string, approval: PendingApproval): Promise<void> {
    if (this.isParent) {
      throw new Error('Cannot store pending approval from parent process');
    }

    if (!process.send) {
      throw new Error('No IPC channel available');
    }

    // Notify parent about the pending approval
    const message: IPCMessage = {
      type: 'pending_approval',
      approvalId,
      data: approval
    };

    process.send(message);
    this.logger.debug('Sent pending approval notification to parent', { approvalId });
  }

  /**
   * Parent process: Send permission response to child
   */
  async storePermissionResponse(approvalId: string, response: PermissionResponse): Promise<void> {
    if (!this.isParent) {
      throw new Error('Cannot send permission response from child process');
    }

    if (!this.childProcess || !this.childProcess.send) {
      throw new Error('Child process not available or no IPC channel');
    }

    const message: IPCMessage = {
      type: 'permission_response',
      approvalId,
      data: response
    };

    this.childProcess.send(message);
    
    this.logger.info('Sent permission response to child', {
      approvalId,
      behavior: response.behavior
    });
  }

  /**
   * Child process: Wait for permission response from parent
   * Uses native IPC events instead of polling
   */
  async waitForPermissionResponse(approvalId: string, timeoutMs: number = 5 * 60 * 1000): Promise<PermissionResponse> {
    if (this.isParent) {
      throw new Error('Cannot wait for permission response from parent process');
    }

    return new Promise((resolve, reject) => {
      // Setup timeout
      const timeout = setTimeout(() => {
        this.pendingApprovals.delete(approvalId);
        this.logger.info('Permission request timed out', { approvalId });
        
        resolve({
          behavior: 'deny',
          message: 'Permission request timed out'
        });
      }, timeoutMs);

      // Store the promise resolvers
      this.pendingApprovals.set(approvalId, {
        resolve,
        reject,
        timeout
      });

      this.logger.debug('Waiting for permission response', { 
        approvalId, 
        timeoutMs 
      });
    });
  }

  /**
   * Get count of pending approvals (for monitoring)
   */
  getPendingCount(): number {
    return this.pendingApprovals.size;
  }

  /**
   * Clean up expired approvals (called periodically)
   */
  cleanupExpired(): number {
    // With IPC, timeouts handle cleanup automatically
    // This method is kept for API compatibility
    return 0;
  }

  /**
   * Cleanup all pending approvals (for shutdown)
   */
  cleanup(): void {
    for (const [approvalId, pending] of this.pendingApprovals.entries()) {
      clearTimeout(pending.timeout);
      pending.reject(new Error('Store cleanup'));
    }
    this.pendingApprovals.clear();
    this.logger.debug('Cleaned up all pending approvals');
  }
}

// Singleton instances for parent and child processes
let parentStore: IPCStore | null = null;
let childStore: IPCStore | null = null;

export function getIPCStore(isParent: boolean = true): IPCStore {
  if (isParent) {
    if (!parentStore) {
      parentStore = new IPCStore(true);
    }
    return parentStore;
  } else {
    if (!childStore) {
      childStore = new IPCStore(false);
    }
    return childStore;
  }
}

// Export the appropriate singleton based on context
export const ipcStore = getIPCStore(typeof process.send === 'undefined');
