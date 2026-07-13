/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import type {
  AutomationNode,
  AutomationEdge,
  NodeTestResult,
  ExecutionContext as AutomationExecutionContext,
} from '@/types/automation';
import type { TestExecutionLog, TestExecutionResult } from '@/components/automations/TestAutomationDialog';

interface ExecutionContext {
  contact?: any;
  deal?: any;
  message?: any;
  trigger?: any;
  variables: Record<string, any>;
}

/**
 * Motor de execução de testes para automações
 * Executa em modo dry-run (simulação) sem realizar ações reais
 */
export class AutomationTestRunner {
  private nodes: AutomationNode[];
  private edges: AutomationEdge[];
  private logs: TestExecutionLog[] = [];
  private context: ExecutionContext;
  private startTime: number = 0;

  constructor(nodes: AutomationNode[], edges: AutomationEdge[], initialContext: any = {}) {
    this.nodes = nodes;
    this.edges = edges;
    this.context = {
      ...initialContext,
      variables: {},
    };
  }

  /**
   * Executa o teste da automação
   */
  async execute(): Promise<TestExecutionResult> {
    this.startTime = Date.now();
    this.logs = [];

    try {
      // Encontrar nó trigger (ponto de partida)
      const triggerNode = this.nodes.find((n) => n.node_type === 'trigger');

      if (!triggerNode) {
        throw new Error('Nenhum nó trigger encontrado na automação');
      }

      this.addLog({
        nodeId: 'system',
        nodeName: 'Sistema',
        nodeType: 'system',
        status: 'running',
        message: 'Iniciando teste de automação...',
      });

      // Executar a partir do trigger
      await this.executeNode(triggerNode);

      // Calcular estatísticas
      const nodesExecuted = this.logs.filter((l) => l.status === 'success').length;
      const nodesFailed = this.logs.filter((l) => l.status === 'error').length;
      const nodesSkipped = this.logs.filter((l) => l.status === 'skipped').length;
      const totalDuration = Date.now() - this.startTime;

      this.addLog({
        nodeId: 'system',
        nodeName: 'Sistema',
        nodeType: 'system',
        status: 'success',
        message: `Teste concluído: ${nodesExecuted} executados, ${nodesFailed} falharam, ${nodesSkipped} ignorados`,
      });

      return {
        success: nodesFailed === 0,
        logs: this.logs,
        totalDuration,
        nodesExecuted,
        nodesFailed,
        nodesSkipped,
      };
    } catch (error: any) {
      this.addLog({
        nodeId: 'system',
        nodeName: 'Sistema',
        nodeType: 'system',
        status: 'error',
        message: 'Erro fatal durante execução do teste',
        error: error.message,
      });

      return {
        success: false,
        logs: this.logs,
        totalDuration: Date.now() - this.startTime,
        nodesExecuted: 0,
        nodesFailed: 1,
        nodesSkipped: 0,
      };
    }
  }

  /**
   * Executa um nó específico
   */
  private async executeNode(node: AutomationNode): Promise<boolean> {
    const nodeStartTime = Date.now();

    this.addLog({
      nodeId: node.id,
      nodeName: node.label ?? '',
      nodeType: node.node_type,
      status: 'running',
      message: `Executando nó ${node.node_type}...`,
    });

    try {
      let shouldContinue = true;
      let nextEdgeHandle: string | null = null;

      // Executar baseado no tipo de nó
      switch (node.node_type) {
        case 'trigger':
          shouldContinue = await this.executeTrigger(node);
          break;
        case 'condition': {
          const conditionResult = await this.executeCondition(node);
          shouldContinue = true;
          nextEdgeHandle = conditionResult ? 'true' : 'false';
          break;
        }
        case 'action':
          shouldContinue = await this.executeAction(node);
          break;
        case 'delay':
          shouldContinue = await this.executeDelay(node);
          break;
        case 'utility':
          shouldContinue = await this.executeUtility(node);
          break;
        default:
          throw new Error(`Tipo de nó desconhecido: ${node.node_type}`);
      }

      const duration = Date.now() - nodeStartTime;

      this.addLog({
        nodeId: node.id,
        nodeName: node.label ?? '',
        nodeType: node.node_type,
        status: 'success',
        message: `Nó executado com sucesso`,
        duration,
      });

      // Encontrar próximos nós
      if (shouldContinue) {
        await this.executeNextNodes(node, nextEdgeHandle);
      }

      return true;
    } catch (error: any) {
      const duration = Date.now() - nodeStartTime;

      this.addLog({
        nodeId: node.id,
        nodeName: node.label ?? '',
        nodeType: node.node_type,
        status: 'error',
        message: `Erro ao executar nó`,
        error: error.message,
        duration,
      });

      return false;
    }
  }

  /**
   * Executa próximos nós conectados
   */
  private async executeNextNodes(currentNode: AutomationNode, sourceHandle: string | null = null) {
    const outgoingEdges = this.edges.filter(
      (e) => e.source_node_id === currentNode.id &&
      (sourceHandle === null || e.source_handle === sourceHandle)
    );

    for (const edge of outgoingEdges) {
      const nextNode = this.nodes.find((n) => n.id === edge.target_node_id);
      if (nextNode) {
        await this.executeNode(nextNode);
      }
    }
  }

  /**
   * Simula execução de trigger
   */
  private async executeTrigger(node: AutomationNode): Promise<boolean> {
    const config = node.config as any;

    this.addLog({
      nodeId: node.id,
      nodeName: node.label ?? '',
      nodeType: node.node_type,
      status: 'running',
      message: `Trigger "${node.node_subtype}" disparado com contexto de teste`,
      output: { trigger_type: node.node_subtype, config },
    });

    // Simular delay de processamento
    await this.simulateDelay(100);

    return true;
  }

  /**
   * Simula execução de condição
   */
  private async executeCondition(node: AutomationNode): Promise<boolean> {
    const config = node.config as any;

    this.addLog({
      nodeId: node.id,
      nodeName: node.label ?? '',
      nodeType: node.node_type,
      status: 'running',
      message: `Avaliando condição "${node.node_subtype}"...`,
    });

    await this.simulateDelay(50);

    // Simular avaliação de condição (sempre retorna true em teste)
    const result = true;

    this.addLog({
      nodeId: node.id,
      nodeName: node.label ?? '',
      nodeType: node.node_type,
      status: 'running',
      message: `Condição avaliada como: ${result ? 'VERDADEIRO' : 'FALSO'}`,
      output: { condition_result: result, config },
    });

    return result;
  }

  /**
   * Simula execução de ação
   */
  private async executeAction(node: AutomationNode): Promise<boolean> {
    const config = node.config as any;

    this.addLog({
      nodeId: node.id,
      nodeName: node.label ?? '',
      nodeType: node.node_type,
      status: 'running',
      message: `Executando ação "${node.node_subtype}" (modo simulação)...`,
    });

    await this.simulateDelay(200);

    // Simular diferentes tipos de ações
    let actionMessage = '';
    let actionOutput: any = {};

    switch (node.node_subtype) {
      case 'send_message': {
        // Fase 104-02b: dry-run honesto sobre os botões configurados (sem simular clique).
        const simBtns: Array<Record<string, unknown>> = Array.isArray(config.buttons) ? config.buttons : [];
        actionMessage = `[SIMULAÇÃO] Mensagem enviada via ${config.channel || 'canal padrão'}${simBtns.length > 0 ? ` com ${simBtns.length} botão(ões)` : ''}`;
        actionOutput = {
          channel: config.channel,
          to: config.to || this.context.contact?.phone || 'destinatário padrão',
          message: config.message_template,
          buttons_sent: simBtns.length,
        };
        break;
      }

      case 'update_field':
        actionMessage = `[SIMULAÇÃO] Campo "${config.field_path}" atualizado`;
        actionOutput = {
          field: config.field_path,
          old_value: 'valor anterior',
          new_value: config.value,
        };
        break;

      case 'add_tag':
        actionMessage = `[SIMULAÇÃO] Tag "${config.tag_name}" adicionada`;
        actionOutput = { tag: config.tag_name };
        break;

      case 'remove_tag':
        actionMessage = `[SIMULAÇÃO] Tag "${config.tag_name}" removida`;
        actionOutput = { tag: config.tag_name };
        break;

      case 'create_deal':
        actionMessage = `[SIMULAÇÃO] Negócio "${config.title}" criado`;
        actionOutput = {
          title: config.title,
          value: config.value,
          pipeline_id: config.pipeline_id,
          stage_id: config.stage_id,
        };
        break;

      case 'create_task':
        actionMessage = `[SIMULAÇÃO] Tarefa "${config.title}" criada`;
        actionOutput = {
          title: config.title,
          priority: config.priority,
          due_date: config.due_date,
        };
        break;

      case 'send_webhook':
        actionMessage = `[SIMULAÇÃO] Webhook enviado para ${config.url}`;
        actionOutput = {
          url: config.url,
          method: config.method,
          status: 200,
        };
        break;

      case 'conversation': {
        const kinds = (Array.isArray(config.steps) ? config.steps : []).map((s: any) => s.kind);
        actionMessage = `[SIMULAÇÃO] Conversa com ${kinds.length} passo(s): ${kinds.join(' → ')}`;
        actionOutput = { steps: kinds };
        break;
      }

      // Fase 104-05b (P2-9): deal actions — dry-run honesto, sem tocar o banco.
      case 'set_deal_outcome':
        actionMessage = `[SIMULAÇÃO] Negócio marcado como "${config.outcome}"${config.loss_reason ? ' (motivo: ' + config.loss_reason + ')' : ''}`;
        actionOutput = { outcome: config.outcome, loss_reason: config.loss_reason };
        break;

      case 'add_deal_product':
        actionMessage = `[SIMULAÇÃO] Produto "${config.product_sku || config.product_name}" adicionado ao negócio (valor seria recalculado)`;
        actionOutput = { product: config.product_sku || config.product_name, quantity: config.quantity };
        break;

      case 'remove_deal_product':
        actionMessage = `[SIMULAÇÃO] Produto "${config.product_sku || config.product_name}" removido do negócio (valor seria recalculado)`;
        actionOutput = { product: config.product_sku || config.product_name };
        break;

      case 'set_deal_adjustments':
        actionMessage = `[SIMULAÇÃO] Ajustes do negócio: desconto=${config.discount || '-'} acréscimo=${config.addition || '-'} frete=${config.freight || '-'}`;
        actionOutput = { discount: config.discount, addition: config.addition, freight: config.freight };
        break;

      // Fase 104-05b (P2-7): honesto — o corpo é percorrido 1 vez na simulação (o
      // testRunner segue edges genericamente, sem iterar de verdade).
      case 'for_each':
        actionMessage = `[SIMULAÇÃO] Loop sobre "${config.source}" (até ${config.max_iterations || 100} iterações). Na simulação o corpo é percorrido 1 vez, sem iteração real.`;
        actionOutput = { source: config.source, item_variable: config.item_variable || 'item' };
        break;

      case 'send_template': {
        // Fase 107-02d: dry-run honesto (botões derivados do template; sem simular clique).
        const stBtns: Array<Record<string, unknown>> = Array.isArray(config.buttons) ? config.buttons : [];
        actionMessage = `[SIMULAÇÃO] Template "${config.template_name || config.template_id || 'não configurado'}" enviado${stBtns.length > 0 ? ` com ${stBtns.length} botão(ões)` : ''}`;
        actionOutput = { template_id: config.template_id, channel_id: config.channel_id, buttons_sent: stBtns.length };
        break;
      }

      default:
        actionMessage = `[SIMULAÇÃO] Ação "${node.node_subtype}" executada`;
        actionOutput = { config };
    }

    this.addLog({
      nodeId: node.id,
      nodeName: node.label ?? '',
      nodeType: node.node_type,
      status: 'running',
      message: actionMessage,
      output: actionOutput,
    });

    return true;
  }

  /**
   * Simula delay
   */
  private async executeDelay(node: AutomationNode): Promise<boolean> {
    const config = node.config as any;

    let delayMessage = '';
    if (config.delay_type === 'fixed') {
      delayMessage = `[SIMULAÇÃO] Aguardaria ${config.duration_value} ${config.duration_unit}`;
    } else if (config.delay_type === 'until_time') {
      delayMessage = `[SIMULAÇÃO] Aguardaria até ${config.target_time}`;
    } else {
      delayMessage = `[SIMULAÇÃO] Delay dinâmico baseado em ${config.field_path}`;
    }

    this.addLog({
      nodeId: node.id,
      nodeName: node.label ?? '',
      nodeType: node.node_type,
      status: 'running',
      message: delayMessage,
      output: { config },
    });

    await this.simulateDelay(100);

    return true;
  }

  /**
   * Simula utility
   */
  private async executeUtility(node: AutomationNode): Promise<boolean> {
    this.addLog({
      nodeId: node.id,
      nodeName: node.label ?? '',
      nodeType: node.node_type,
      status: 'running',
      message: `Executando utilitário "${node.node_subtype}"`,
    });

    await this.simulateDelay(50);

    // Stop node encerra o fluxo
    if (node.node_subtype === 'stop') {
      return false;
    }

    return true;
  }

  /**
   * Simula delay de processamento
   */
  private async simulateDelay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Executa um único node isoladamente (para testes individuais)
   */
  async executeSingleNode(
    nodeId: string,
    inputContext: Partial<AutomationExecutionContext>
  ): Promise<NodeTestResult> {
    const node = this.nodes.find((n) => n.id === nodeId);
    if (!node) {
      throw new Error(`Node com ID ${nodeId} não encontrado`);
    }

    const startTime = Date.now();
    
    // Construir contexto de execução completo
    const fullContext: ExecutionContext = {
      ...this.context,
      ...inputContext,
      variables: {
        ...this.context.variables,
        ...(inputContext.variables || {}),
      },
    };

    // Capturar input antes da execução
    const inputData: Record<string, any> = {
      nodeConfig: node.config,
      context: {
        contact: fullContext.contact,
        deal: fullContext.deal,
        message: fullContext.message,
        trigger: fullContext.trigger,
        variables: fullContext.variables,
      },
    };

    try {
      let output: Record<string, any> = {};

      // Executar baseado no tipo de nó
      switch (node.node_type) {
        case 'trigger':
          await this.executeTrigger(node);
          output = {
            trigger_type: node.node_subtype,
            config: node.config,
            context: fullContext,
          };
          break;

        case 'condition': {
          const conditionResult = await this.executeCondition(node);
          output = {
            condition_result: conditionResult,
            config: node.config,
            evaluated_as: conditionResult ? 'true' : 'false',
            context: fullContext,
          };
          break;
        }

        case 'action': {
          await this.executeAction(node);
          // Capturar output da ação
          const actionLog = this.logs.find(
            (l) => l.nodeId === node.id && l.output
          );
          output = {
            action_type: node.node_subtype,
            config: node.config,
            result: actionLog?.output || {},
            context: fullContext,
          };
          break;
        }

        case 'delay':
          await this.executeDelay(node);
          output = {
            delay_type: (node.config as any).delay_type || 'fixed',
            config: node.config,
            context: fullContext,
          };
          break;

        case 'utility':
          await this.executeUtility(node);
          output = {
            utility_type: node.node_subtype,
            config: node.config,
            context: fullContext,
          };
          break;

        default:
          throw new Error(`Tipo de nó desconhecido: ${node.node_type}`);
      }

      const duration = Date.now() - startTime;

      return {
        nodeId: node.id,
        nodeLabel: node.label || node.node_subtype,
        nodeType: node.node_type,
        nodeSubtype: node.node_subtype,
        status: 'success',
        input: inputData,
        output: output,
        duration,
      };
    } catch (error: any) {
      const duration = Date.now() - startTime;

      return {
        nodeId: node.id,
        nodeLabel: node.label || node.node_subtype,
        nodeType: node.node_type,
        nodeSubtype: node.node_subtype,
        status: 'error',
        input: inputData,
        output: {},
        error: error.message,
        duration,
      };
    }
  }

  /**
   * Adiciona log de execução
   */
  private addLog(log: Omit<TestExecutionLog, 'id' | 'timestamp'>) {
    this.logs.push({
      ...log,
      id: `${log.nodeId}-${Date.now()}-${Math.random()}`,
      timestamp: new Date(),
    });
  }
}
