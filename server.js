#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const server = new Server(
  {
    name: 'bun-mcp',
    version: '0.1.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'run_script',
        description: 'Execute TypeScript/JavaScript code using Bun runtime',
        inputSchema: {
          type: 'object',
          properties: {
            script: { 
              type: 'string', 
              description: 'TypeScript/JavaScript code to execute. Supports imports, async/await, and full Bun APIs.' 
            },
          },
          required: ['script'],
        },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  if (name !== 'run_script') {
    throw new Error(`Unknown tool: ${name}`);
  }

  try {
    const tempDir = tmpdir();
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(7);
    const scriptFile = join(tempDir, `mcp-bun-${timestamp}-${random}.ts`);
    
    await fs.writeFile(scriptFile, args.script);
    
    const result = await new Promise((resolve, reject) => {
      let output = '';
      let errorOutput = '';
      
      const bunProcess = spawn('bun', ['run', scriptFile], {
        env: { ...process.env },
        cwd: process.cwd(),
      });
      
      bunProcess.stdout.on('data', (data) => {
        output += data.toString();
      });
      
      bunProcess.stderr.on('data', (data) => {
        errorOutput += data.toString();
      });
      
      bunProcess.on('close', (code) => {
        resolve({ 
          success: code === 0, 
          output: output.trim(), 
          error: errorOutput.trim(),
          exitCode: code 
        });
      });
      
      bunProcess.on('error', (err) => {
        reject(new Error(`Failed to spawn Bun process: ${err.message}`));
      });
      
      setTimeout(() => {
        bunProcess.kill('SIGTERM');
        reject(new Error('Script execution timeout (10 seconds)'));
      }, 10000);
    });
    
    await fs.unlink(scriptFile).catch(() => {});
    
    if (result.success) {
      return {
        content: [
          {
            type: 'text',
            text: result.output || '(no output)',
          },
        ],
      };
    } else {
      const errorMessage = result.error || `Process exited with code ${result.exitCode}`;
      return {
        content: [
          {
            type: 'text',
            text: `Error: ${errorMessage}`,
          },
        ],
      };
    }
  } catch (error) {
    return {
      content: [
        {
          type: 'text',
          text: `Error: ${error.message}`,
        },
      ],
    };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);

console.error('bun-mcp server running on stdio');