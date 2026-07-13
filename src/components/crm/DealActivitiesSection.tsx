import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Plus,
  CheckCircle2,
  Circle,
  Calendar,
  User,
  ListTodo,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface TaskItem {
  id: string;
  title: string;
  description: string;
  dueDate: string;
  assignee: string;
  status: "pending" | "in_progress" | "done";
  type: "task" | "call" | "meeting" | "email";
}

interface DealActivitiesSectionProps {
  dealId: string;
  disabled?: boolean;
}

const typeLabels: Record<TaskItem["type"], string> = {
  task: "Tarefa",
  call: "Ligacao",
  meeting: "Reuniao",
  email: "E-mail",
};

const statusLabels: Record<TaskItem["status"], string> = {
  pending: "Pendente",
  in_progress: "Em andamento",
  done: "Concluido",
};

const statusColors: Record<TaskItem["status"], string> = {
  pending: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400",
  in_progress: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
  done: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
};

export function DealActivitiesSection({
  disabled = false,
}: DealActivitiesSectionProps) {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [newTask, setNewTask] = useState<Omit<TaskItem, "id" | "status">>({
    title: "",
    description: "",
    dueDate: "",
    assignee: "",
    type: "task",
  });

  const handleAddTask = () => {
    if (!newTask.title.trim()) return;

    const task: TaskItem = {
      ...newTask,
      id: crypto.randomUUID(),
      status: "pending",
    };

    setTasks(prev => [task, ...prev]);
    setNewTask({ title: "", description: "", dueDate: "", assignee: "", type: "task" });
    setShowForm(false);
  };

  const toggleTaskStatus = (id: string) => {
    setTasks(prev =>
      prev.map(t => {
        if (t.id !== id) return t;
        const nextStatus: Record<TaskItem["status"], TaskItem["status"]> = {
          pending: "in_progress",
          in_progress: "done",
          done: "pending",
        };
        return { ...t, status: nextStatus[t.status] };
      })
    );
  };

  const removeTask = (id: string) => {
    setTasks(prev => prev.filter(t => t.id !== id));
  };

  const formatDate = (dateString: string): string => {
    if (!dateString) return "";
    const date = new Date(dateString + "T00:00:00");
    return date.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  };

  const isOverdue = (dateString: string, status: string): boolean => {
    if (!dateString || status === "done") return false;
    const dueDate = new Date(dateString + "T23:59:59");
    return dueDate < new Date();
  };

  return (
    <div className="space-y-4">
      {/* Add task form */}
      {showForm ? (
        <div className="border rounded-lg p-4 space-y-3 bg-muted/30">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-medium">Nova atividade</h4>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowForm(false)}
              aria-label="Fechar formulario"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>

          <div>
            <Label htmlFor="task-title" className="text-xs">
              Titulo
            </Label>
            <Input
              id="task-title"
              placeholder="Ex: Ligar para cliente"
              value={newTask.title}
              onChange={e => setNewTask(prev => ({ ...prev, title: e.target.value }))}
              disabled={disabled}
              className="h-8"
              autoFocus
            />
          </div>

          <div>
            <Label htmlFor="task-description" className="text-xs">
              Descricao
            </Label>
            <Textarea
              id="task-description"
              placeholder="Detalhes da atividade..."
              value={newTask.description}
              onChange={e => setNewTask(prev => ({ ...prev, description: e.target.value }))}
              disabled={disabled}
              rows={2}
              className="text-sm"
            />
          </div>

          <div className="flex gap-3">
            <div className="flex-1">
              <Label htmlFor="task-type" className="text-xs">
                Tipo
              </Label>
              <Select
                value={newTask.type}
                onValueChange={(v: TaskItem["type"]) =>
                  setNewTask(prev => ({ ...prev, type: v }))
                }
                disabled={disabled}
              >
                <SelectTrigger id="task-type" className="h-8">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(typeLabels).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex-1">
              <Label htmlFor="task-due" className="text-xs">
                Data limite
              </Label>
              <Input
                id="task-due"
                type="date"
                value={newTask.dueDate}
                onChange={e => setNewTask(prev => ({ ...prev, dueDate: e.target.value }))}
                disabled={disabled}
                className="h-8 text-sm"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="task-assignee" className="text-xs">
              Responsavel
            </Label>
            <Input
              id="task-assignee"
              placeholder="Nome do responsavel"
              value={newTask.assignee}
              onChange={e => setNewTask(prev => ({ ...prev, assignee: e.target.value }))}
              disabled={disabled}
              className="h-8"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setShowForm(false)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={handleAddTask}
              disabled={disabled || !newTask.title.trim()}
            >
              Adicionar
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setShowForm(true)}
          disabled={disabled}
          className="w-full"
        >
          <Plus className="w-4 h-4 mr-2" />
          Nova atividade
        </Button>
      )}

      {/* Task list */}
      {tasks.length === 0 && !showForm ? (
        <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
          <ListTodo className="w-10 h-10 mb-3 opacity-50" />
          <p className="text-sm font-mono">// nenhuma atividade registrada</p>
          <p className="text-xs font-mono">&gt; crie atividades para acompanhar o progresso do deal</p>
        </div>
      ) : (
        <div className="space-y-2">
          {tasks.map(task => (
            <div
              key={task.id}
              className={cn(
                "flex items-start gap-3 p-3 rounded-lg border transition-colors",
                task.status === "done" && "opacity-60",
                "hover:bg-muted/30"
              )}
            >
              <button
                type="button"
                onClick={() => toggleTaskStatus(task.id)}
                className="mt-0.5 shrink-0 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 rounded-full"
                aria-label={`Alterar status: ${statusLabels[task.status]}`}
              >
                {task.status === "done" ? (
                  <CheckCircle2 className="w-5 h-5 text-green-500" />
                ) : (
                  <Circle
                    className={cn(
                      "w-5 h-5",
                      task.status === "in_progress"
                        ? "text-blue-500"
                        : "text-muted-foreground"
                    )}
                  />
                )}
              </button>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={cn(
                      "text-sm font-medium",
                      task.status === "done" && "line-through"
                    )}
                  >
                    {task.title}
                  </span>
                  <Badge
                    variant="secondary"
                    className={cn("text-xs", statusColors[task.status])}
                  >
                    {statusLabels[task.status]}
                  </Badge>
                  <Badge variant="outline" className="text-xs">
                    {typeLabels[task.type]}
                  </Badge>
                </div>

                {task.description && (
                  <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                    {task.description}
                  </p>
                )}

                <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground">
                  {task.dueDate && (
                    <span
                      className={cn(
                        "flex items-center gap-1",
                        isOverdue(task.dueDate, task.status) && "text-destructive font-medium"
                      )}
                    >
                      <Calendar className="w-3 h-3" />
                      {formatDate(task.dueDate)}
                      {isOverdue(task.dueDate, task.status) && " (atrasada)"}
                    </span>
                  )}
                  {task.assignee && (
                    <span className="flex items-center gap-1">
                      <User className="w-3 h-3" />
                      {task.assignee}
                    </span>
                  )}
                </div>
              </div>

              <Button
                variant="ghost"
                size="sm"
                className="shrink-0 text-muted-foreground hover:text-destructive"
                onClick={() => removeTask(task.id)}
                aria-label={`Remover atividade: ${task.title}`}
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
