/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import React, { memo } from 'react';
import { Handle, Position, NodeProps } from 'reactflow';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Database,
  Globe,
  GitBranch,
  Repeat,
  CheckCircle,
  Send,
  Calendar,
  Calculator,
  Type,
  Sparkles,
  Settings,
} from 'lucide-react';

interface StepNodeData {
  label: string;
  type: string;
  config: Record<string, any>;
}

const stepTypeIcons: Record<string, React.ReactNode> = {
  query_database: <Database className="h-4 w-4" />,
  insert_record: <Database className="h-4 w-4" />,
  update_record: <Database className="h-4 w-4" />,
  delete_record: <Database className="h-4 w-4" />,
  http_request: <Globe className="h-4 w-4" />,
  transform: <Settings className="h-4 w-4" />,
  validate: <CheckCircle className="h-4 w-4" />,
  condition: <GitBranch className="h-4 w-4" />,
  loop: <Repeat className="h-4 w-4" />,
  send_message: <Send className="h-4 w-4" />,
  date_time: <Calendar className="h-4 w-4" />,
  math: <Calculator className="h-4 w-4" />,
  text: <Type className="h-4 w-4" />,
  generate: <Sparkles className="h-4 w-4" />,
};

const stepTypeColors: Record<string, string> = {
  query_database: 'bg-blue-500',
  insert_record: 'bg-green-500',
  update_record: 'bg-yellow-500',
  delete_record: 'bg-red-500',
  http_request: 'bg-purple-500',
  transform: 'bg-indigo-500',
  validate: 'bg-teal-500',
  condition: 'bg-orange-500',
  loop: 'bg-pink-500',
  send_message: 'bg-cyan-500',
  date_time: 'bg-lime-500',
  math: 'bg-amber-500',
  text: 'bg-slate-500',
  generate: 'bg-violet-500',
};

const stepTypeLabels: Record<string, string> = {
  query_database: 'Query DB',
  insert_record: 'Insert',
  update_record: 'Update',
  delete_record: 'Delete',
  http_request: 'HTTP',
  transform: 'Transform',
  validate: 'Validate',
  condition: 'Condition',
  loop: 'Loop',
  send_message: 'Send Msg',
  date_time: 'Date/Time',
  math: 'Math',
  text: 'Text',
  generate: 'AI Generate',
};

function StepNode({ data, selected }: NodeProps<StepNodeData>) {
  const icon = stepTypeIcons[data.type] || <Settings className="h-4 w-4" />;
  const color = stepTypeColors[data.type] || 'bg-gray-500';
  const typeLabel = stepTypeLabels[data.type] || data.type;

  return (
    <div className="relative">
      {/* Input Handle */}
      <Handle
        type="target"
        position={Position.Top}
        className="w-3 h-3 !bg-blue-500"
      />

      <Card
        className={`w-[250px] transition-all ${
          selected ? 'ring-2 ring-blue-500 shadow-lg' : ''
        }`}
      >
        <CardContent className="p-3 space-y-2">
          {/* Header */}
          <div className="flex items-center gap-2">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center text-white ${color}`}
            >
              {icon}
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="font-medium text-sm truncate">{data.label}</h4>
              <Badge variant="secondary" className="text-xs">
                {typeLabel}
              </Badge>
            </div>
          </div>

          {/* Config Preview */}
          {Object.keys(data.config).length > 0 && (
            <div className="text-xs text-muted-foreground space-y-1">
              {Object.entries(data.config)
                .slice(0, 2)
                .map(([key, value]) => (
                  <div key={key} className="flex items-center gap-1">
                    <span className="font-medium">{key}:</span>
                    <span className="truncate">
                      {typeof value === 'object'
                        ? JSON.stringify(value)
                        : String(value)}
                    </span>
                  </div>
                ))}
              {Object.keys(data.config).length > 2 && (
                <span className="text-xs text-muted-foreground">
                  +{Object.keys(data.config).length - 2} more
                </span>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Output Handle */}
      <Handle
        type="source"
        position={Position.Bottom}
        className="w-3 h-3 !bg-green-500"
      />

      {/* Conditional Handles (para condition nodes) */}
      {data.type === 'condition' && (
        <>
          <Handle
            type="source"
            position={Position.Right}
            id="true"
            className="w-3 h-3 !bg-green-500"
            style={{ top: '50%', right: '-6px' }}
          />
          <Handle
            type="source"
            position={Position.Left}
            id="false"
            className="w-3 h-3 !bg-red-500"
            style={{ top: '50%', left: '-6px' }}
          />
        </>
      )}
    </div>
  );
}

export default memo(StepNode);
