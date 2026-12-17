import { useState, useCallback, useMemo } from "react";
import { useAtomValue } from "jotai";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Plus, FolderPlus, Copy, Trash2, Pencil, Eye, EyeOff, Lock, Unlock, FolderInput, FolderOutput, ChevronRight, ChevronDown } from "lucide-react";
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
  ContextMenu, type ContextMenuItem, type ContextMenuState,
} from "@rightplace/ui";
import {
  imageEditorLayersAtom,
  imageEditorActiveLayerIdAtom,
} from "../stores/imageEditorAtoms.js";
import { BLEND_MODES, type BlendMode, type LayerNode, type LayerGroupData } from "../lib/layerStack.js";
import { LayerItem } from "./LayerItem";

// ── Sortable wrapper for each layer row ─────────────────────────────

function SortableLayerRow({
  node,
  active,
  isLastLayer,
  revision,
  depth,
  collapsed,
  childCount,
  onSelect,
  onToggleVisibility,
  onToggleLock,
  onRename,
  onDelete,
  onDuplicate,
  onContextMenu,
  onToggleCollapse,
}: {
  node: LayerNode;
  active: boolean;
  isLastLayer: boolean;
  revision: number;
  depth: number;
  collapsed?: boolean;
  childCount?: number;
  onSelect: () => void;
  onToggleVisibility: () => void;
  onToggleLock: () => void;
  onRename: (name: string) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onToggleCollapse?: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: node.id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : undefined,
  };

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners} className="comp-image-editor-layers__sortable">
      {node.type === "group" ? (
        <GroupHeader
          node={node}
          active={active}
          depth={depth}
          collapsed={collapsed ?? false}
          childCount={childCount ?? 0}
          onSelect={onSelect}
          onToggleVisibility={onToggleVisibility}
          onToggleCollapse={onToggleCollapse!}
          onContextMenu={onContextMenu}
        />
      ) : (
        <LayerItem
          node={node}
          active={active}
          isLastLayer={isLastLayer}
          revision={revision}
          depth={depth}
          onSelect={onSelect}
          onToggleVisibility={onToggleVisibility}
          onToggleLock={onToggleLock}
          onRename={onRename}
          onDelete={onDelete}
          onDuplicate={onDuplicate}
          onContextMenu={onContextMenu}
        />
      )}
    </div>
  );
}

// ── Group Header Row ────────────────────────────────────────────────

function GroupHeader({
  node,
  active,
  depth,
  collapsed,
  childCount,
  onSelect,
  onToggleVisibility,
  onToggleCollapse,
  onContextMenu,
}: {
  node: LayerGroupData & { type: "group" };
  active: boolean;
  depth: number;
  collapsed: boolean;
  childCount: number;
  onSelect: () => void;
  onToggleVisibility: () => void;
  onToggleCollapse: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
}) {
  return (
    <div
      className={`comp-image-editor-layer-item comp-image-editor-layer-item--group ${active ? "comp-image-editor-layer-item--active" : ""} ${!node.visible ? "comp-image-editor-layer-item--hidden" : ""} group flex items-center gap-1 h-8 px-1 cursor-pointer select-none ${
        active ? "bg-foreground/10" : "hover:bg-foreground/[0.04]"
      } ${!node.visible ? "opacity-40" : ""}`}
      style={{ paddingLeft: depth * 16 }}
      onClick={onSelect}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onSelect();
        onContextMenu(e);
      }}
    >
      {/* Collapse toggle */}
      <button
        className="comp-image-editor-layer-item__collapse shrink-0 w-5 h-5 flex items-center justify-center rounded hover:bg-foreground/10"
        onClick={(e) => {
          e.stopPropagation();
          onToggleCollapse();
        }}
      >
        {collapsed ? (
          <ChevronRight className="w-3.5 h-3.5 opacity-70" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 opacity-70" />
        )}
      </button>

      {/* Visibility toggle */}
      <button
        className="comp-image-editor-layer-item__visibility shrink-0 w-5 h-5 flex items-center justify-center rounded hover:bg-foreground/10"
        onClick={(e) => {
          e.stopPropagation();
          onToggleVisibility();
        }}
      >
        {node.visible ? (
          <Eye className="w-3.5 h-3.5 opacity-50" />
        ) : (
          <EyeOff className="w-3.5 h-3.5 opacity-30" />
        )}
      </button>

      {/* Group icon + name */}
      <FolderPlus className="comp-image-editor-layer-item__group-icon shrink-0 w-3.5 h-3.5 opacity-50" />
      <span className="comp-image-editor-layer-item__name flex-1 min-w-0 truncate">
        {node.name}
      </span>
      <span className="comp-image-editor-layer-item__count shrink-0 opacity-40 pr-1">
        {childCount}
      </span>
    </div>
  );
}

// ── LayerPanel ──────────────────────────────────────────────────────

interface LayerPanelProps {
  revision: number;
  onAddLayer: () => void;
  onAddGroup: () => void;
  onDeleteLayer: (id: string) => void;
  onDuplicateLayer: (id: string) => void;
  onMoveLayer: (fromIdx: number, toIdx: number) => void;
  onSelectLayer: (id: string) => void;
  onToggleVisibility: (id: string, visible: boolean) => void;
  onToggleLock: (id: string, locked: boolean) => void;
  onRename: (id: string, name: string) => void;
  onOpacityChange: (id: string, opacity: number) => void;
  onBlendModeChange: (id: string, blendMode: BlendMode) => void;
  onSetParent: (layerId: string, groupId: string | null) => void;
  onToggleCollapse: (id: string, collapsed: boolean) => void;
}

export function LayerPanel({
  revision,
  onAddLayer,
  onAddGroup,
  onDeleteLayer,
  onDuplicateLayer,
  onMoveLayer,
  onSelectLayer,
  onToggleVisibility,
  onToggleLock,
  onRename,
  onOpacityChange,
  onBlendModeChange,
  onSetParent,
  onToggleCollapse,
}: LayerPanelProps) {
  const layers = useAtomValue(imageEditorLayersAtom);
  const activeLayerId = useAtomValue(imageEditorActiveLayerIdAtom);

  // Build hierarchical display list: groups with children nested underneath
  const displayItems = useMemo(() => {
    const rootNodes = layers.filter((n) => n.parentId === null);
    const result: { node: LayerNode; depth: number }[] = [];

    // Reversed: data idx 0 = bottom, display top-to-bottom = highest idx first
    for (let i = rootNodes.length - 1; i >= 0; i--) {
      const node = rootNodes[i];
      result.push({ node, depth: 0 });

      if (node.type === "group" && !node.collapsed) {
        const children = layers.filter((n) => n.parentId === node.id);
        for (let j = children.length - 1; j >= 0; j--) {
          result.push({ node: children[j], depth: 1 });
        }
      }
    }

    return result;
  }, [layers]);

  const displayIds = useMemo(() => displayItems.map((d) => d.node.id), [displayItems]);

  const childCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of layers) {
      if (n.type === "group") {
        map.set(n.id, layers.filter((c) => c.parentId === n.id).length);
      }
    }
    return map;
  }, [layers]);

  const activeNode = useMemo(
    () => layers.find((n) => n.id === activeLayerId) ?? null,
    [layers, activeLayerId],
  );

  const isLastLayer = layers.filter((n) => n.type === "layer").length <= 1;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  // ── Context menu state ──────────────────────────────────────────
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);

  const groups = useMemo(() => layers.filter((n) => n.type === "group"), [layers]);

  const buildContextMenu = useCallback(
    (node: LayerNode, e: React.MouseEvent) => {
      const canDelete = node.type === "group" || !isLastLayer;
      const items: ContextMenuItem[] = [
        {
          label: "Rename",
          icon: Pencil,
          onAction: () => {
            const row = (e.target as HTMLElement).closest(".comp-image-editor-layer-item");
            const nameEl = row?.querySelector<HTMLElement>(".comp-image-editor-layer-item__name");
            if (nameEl) {
              nameEl.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
            }
          },
        },
        {
          label: "Duplicate",
          icon: Copy,
          onAction: () => onDuplicateLayer(node.id),
        },
        {
          label: node.visible ? "Hide" : "Show",
          icon: node.visible ? EyeOff : Eye,
          onAction: () => onToggleVisibility(node.id, !node.visible),
        },
        {
          label: node.locked ? "Unlock" : "Lock",
          icon: node.locked ? Unlock : Lock,
          onAction: () => onToggleLock(node.id, !node.locked),
        },
      ];

      // Group assignment options (not for group nodes themselves)
      if (node.type === "layer") {
        const availableGroups = groups.filter((g) => g.id !== node.parentId);
        if (availableGroups.length > 0 || node.parentId) {
          items.push({ label: "", separator: true, onAction: () => {} });
        }
        for (const g of availableGroups) {
          items.push({
            label: `Move to ${g.name}`,
            icon: FolderInput,
            onAction: () => onSetParent(node.id, g.id),
          });
        }
        if (node.parentId) {
          items.push({
            label: "Remove from Group",
            icon: FolderOutput,
            onAction: () => onSetParent(node.id, null),
          });
        }
      }

      items.push({ label: "", separator: true, onAction: () => {} });
      items.push({
        label: "Delete",
        icon: Trash2,
        danger: true,
        disabled: !canDelete,
        onAction: () => onDeleteLayer(node.id),
      });
      setCtxMenu({ x: e.clientX, y: e.clientY, items });
    },
    [isLastLayer, groups, onDuplicateLayer, onToggleVisibility, onToggleLock, onDeleteLayer, onSetParent],
  );

  // Convert display indices back to data indices on drag end
  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;

      const fromDataIdx = layers.findIndex((n) => n.id === active.id);
      const toDataIdx = layers.findIndex((n) => n.id === over.id);
      if (fromDataIdx < 0 || toDataIdx < 0) return;

      onMoveLayer(fromDataIdx, toDataIdx);
    },
    [layers, onMoveLayer],
  );

  return (
    <div className="comp-image-editor-layers flex flex-col h-full">
      {/* Active layer controls */}
      {activeNode && activeNode.type === "layer" && (
        <div className="comp-image-editor-layers__active flex flex-col gap-2 p-3 border-b border-border">
          {/* Blend mode */}
          <div className="comp-image-editor-layers__field flex flex-col gap-1">
            <span className="comp-image-editor-layers__label text-sm">Blend</span>
            <Select value={activeNode.blendMode} onValueChange={(v) => onBlendModeChange(activeNode.id, v as BlendMode)}>
              <SelectTrigger className="comp-image-editor-layers__blend-trigger h-7 px-2 rounded-md text-sm w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BLEND_MODES.map((m) => (
                  <SelectItem key={m.value} value={m.value} className="text-sm">
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Opacity */}
          <div className="comp-image-editor-layers__field flex flex-col gap-1">
            <div className="comp-image-editor-layers__opacity-row flex items-center justify-between">
              <span className="comp-image-editor-layers__label text-sm">Opacity</span>
              <span className="comp-image-editor-layers__value text-sm tabular-nums w-8 text-right">
                {Math.round(activeNode.opacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(activeNode.opacity * 100)}
              onChange={(e) =>
                onOpacityChange(activeNode.id, Number(e.target.value) / 100)
              }
              className="comp-image-editor-layers__opacity-slider w-full accent-primary h-1"
            />
          </div>
        </div>
      )}

      {/* Layer list */}
      <div className="comp-image-editor-layers__list flex-1 overflow-y-auto">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={displayIds}
            strategy={verticalListSortingStrategy}
          >
            {displayItems.map(({ node, depth }) => (
              <SortableLayerRow
                key={node.id}
                node={node}
                active={node.id === activeLayerId}
                isLastLayer={isLastLayer}
                revision={revision}
                depth={depth}
                collapsed={node.type === "group" ? node.collapsed : undefined}
                childCount={node.type === "group" ? childCountMap.get(node.id) ?? 0 : undefined}
                onSelect={() => onSelectLayer(node.id)}
                onToggleVisibility={() =>
                  onToggleVisibility(node.id, !node.visible)
                }
                onToggleLock={() => onToggleLock(node.id, !node.locked)}
                onRename={(name) => onRename(node.id, name)}
                onDelete={() => onDeleteLayer(node.id)}
                onDuplicate={() => onDuplicateLayer(node.id)}
                onContextMenu={(e) => buildContextMenu(node, e)}
                onToggleCollapse={node.type === "group" ? () => onToggleCollapse(node.id, !node.collapsed) : undefined}
              />
            ))}
          </SortableContext>
        </DndContext>
      </div>

      {/* Bottom toolbar */}
      <div className="comp-image-editor-layers__toolbar flex items-center gap-0.5 px-2 py-1.5 border-t border-border">
        <button
          onClick={() => onAddLayer()}
          className="comp-image-editor-layers__action comp-image-editor-layers__action--add w-7 h-7 flex items-center justify-center rounded hover:bg-foreground/[0.06]"
          title="Add layer"
        >
          <Plus className="w-4 h-4 opacity-70" />
        </button>
        <button
          onClick={() => onAddGroup()}
          className="comp-image-editor-layers__action comp-image-editor-layers__action--group w-7 h-7 flex items-center justify-center rounded hover:bg-foreground/[0.06]"
          title="Add group"
        >
          <FolderPlus className="w-4 h-4 opacity-70" />
        </button>
        <button
          onClick={() => activeLayerId && onDuplicateLayer(activeLayerId)}
          disabled={!activeLayerId}
          className="comp-image-editor-layers__action comp-image-editor-layers__action--dup w-7 h-7 flex items-center justify-center rounded hover:bg-foreground/[0.06] disabled:opacity-20"
          title="Duplicate layer"
        >
          <Copy className="w-4 h-4 opacity-70" />
        </button>
        <div className="comp-image-editor-layers__spacer flex-1" />
        <button
          onClick={() => activeLayerId && onDeleteLayer(activeLayerId)}
          disabled={!activeLayerId || isLastLayer}
          className="comp-image-editor-layers__action comp-image-editor-layers__action--delete w-7 h-7 flex items-center justify-center rounded hover:bg-foreground/[0.06] disabled:opacity-20"
          title="Delete layer"
        >
          <Trash2 className="w-4 h-4 opacity-70" />
        </button>
      </div>

      {/* Context menu */}
      <ContextMenu state={ctxMenu} onClose={() => setCtxMenu(null)} />
    </div>
  );
}
