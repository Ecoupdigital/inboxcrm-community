import { useState } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  useReactFlow,
  type EdgeProps,
} from 'reactflow';
import { X } from 'lucide-react';

/**
 * Edge customizada que permite remover uma única conexão entre dois blocos.
 *
 * Passar o mouse sobre a linha (ou selecioná-la com clique) revela um botão X
 * no meio do trajeto. O clique chama `deleteElements`, que dispara o mesmo
 * fluxo `onEdgesChange` → `deleteEdge` (DB) + histórico já usado pelo Delete/Backspace,
 * então não há lógica de persistência duplicada aqui.
 */
export default function DeletableEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  markerEnd,
  label,
  labelStyle,
  labelBgStyle,
  selected,
}: EdgeProps) {
  const { deleteElements } = useReactFlow();
  const [hovered, setHovered] = useState(false);

  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const show = hovered || !!selected;

  const handleDelete = (event: React.MouseEvent) => {
    event.stopPropagation();
    deleteElements({ edges: [{ id }] });
  };

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={style}
        markerEnd={markerEnd}
        interactionWidth={30}
        label={label}
        labelX={labelX}
        labelY={labelY}
        labelStyle={labelStyle}
        labelShowBg
        labelBgStyle={labelBgStyle}
        labelBgPadding={[6, 4]}
        labelBgBorderRadius={4}
      />

      {/* Faixa transparente larga ao longo da linha: alvo generoso pra detectar hover
          (o interactionWidth do BaseEdge não atualiza o nosso estado local). Sem
          stopPropagation, o clique ainda borbulha pro React Flow e seleciona a edge. */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={30}
        style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      />

      <EdgeLabelRenderer>
        <div
          className="nodrag nopan"
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY - 14}px)`,
            pointerEvents: 'all',
          }}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
        >
          <button
            type="button"
            onClick={handleDelete}
            aria-label="Remover conexão"
            title="Remover conexão"
            className="flex items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-sm transition-colors hover:border-destructive hover:bg-destructive hover:text-destructive-foreground"
            style={{
              width: 18,
              height: 18,
              opacity: show ? 1 : 0,
              pointerEvents: show ? 'all' : 'none',
              transition: 'opacity 120ms ease, color 120ms ease, background-color 120ms ease, border-color 120ms ease',
            }}
          >
            <X size={11} strokeWidth={2.5} />
          </button>
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
