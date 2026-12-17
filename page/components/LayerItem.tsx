import { useState, useRef, useEffect, useCallback } from "react";
import { Eye, EyeOff, Lock, Unlock } from "lucide-react";
import type { LayerNode } from "../lib/layerStack.js";

interface LayerItemProps {
  node: LayerNode;
  active: boolean;
  isLastLayer: boolean;
  revision: number;
  depth?: number;
  onSelect: () => void;
  onToggleVisibility: () => void;
  onToggleLock: () => void;
  onRename: (name: string) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
}

export function LayerItem({
  node,
  active,
  isLastLayer,
  revision,
  depth = 0,
  onSelect,
  onToggleVisibility,
  onToggleLock,
  onRename,
  onDelete,
  onDuplicate,
  onContextMenu,
}: LayerItemProps) {
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(node.name);
  const inputRef = useRef<HTMLInputElement>(null);
  const thumbRef = useRef<HTMLCanvasElement>(null);

  // Generate thumbnail from layer canvas — re-render when revision changes (draw, etc.)
  useEffect(() => {
    if (node.type !== "layer" || !thumbRef.current) return;
    const ctx = thumbRef.current.getContext("2d");
    if (!ctx) return;
    const tw = 32, th = 24;
    const sw = node.canvas.width;
    const sh = node.canvas.height;
    ctx.clearRect(0, 0, tw, th);
    if (sw <= 0 || sh <= 0) return;
    const scale = Math.min(tw / sw, th / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    const dx = (tw - dw) / 2;
    const dy = (th - dh) / 2;
    ctx.drawImage(node.canvas, dx, dy, dw, dh);
  }, [node, revision]);

  // Focus input when entering edit mode
  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const commitRename = useCallback(() => {
    setEditing(false);
    const trimmed = editValue.trim();
    if (trimmed && trimmed !== node.name) {
      onRename(trimmed);
    } else {
      setEditValue(node.name);
    }
  }, [editValue, node.name, onRename]);

  const handleDoubleClick = () => {
    setEditValue(node.name);
    setEditing(true);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      commitRename();
    } else if (e.key === "Escape") {
      setEditValue(node.name);
      setEditing(false);
    }
  };

  return (
    <div
      className={`comp-image-editor-layer-item ${active ? "comp-image-editor-layer-item--active" : ""} ${!node.visible ? "comp-image-editor-layer-item--hidden" : ""} ${node.locked ? "comp-image-editor-layer-item--locked" : ""} group flex items-center gap-1.5 h-8 px-1 cursor-pointer select-none ${
        active ? "bg-foreground/10" : "hover:bg-foreground/[0.04]"
      } ${!node.visible ? "opacity-40" : ""}`}
      style={{ paddingLeft: depth > 0 ? depth * 16 : undefined }}
      onClick={onSelect}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onSelect();
        onContextMenu(e);
      }}
    >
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

      {/* Thumbnail */}
      {node.type === "layer" ? (
        <canvas
          ref={thumbRef}
          width={32}
          height={24}
          className="comp-image-editor-layer-item__thumb shrink-0 rounded-sm border border-border/20 bg-foreground/5"
        />
      ) : (
        <div className="comp-image-editor-layer-item__thumb comp-image-editor-layer-item__thumb--group shrink-0 w-8 h-6 rounded-sm border border-border/20 bg-foreground/5 flex items-center justify-center">
          <span className="comp-image-editor-layer-item__group-tag text-[9px] font-medium opacity-50">GRP</span>
        </div>
      )}

      {/* Name (editable on double-click) */}
      {editing ? (
        <input
          ref={inputRef}
          type="text"
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onBlur={commitRename}
          onKeyDown={handleKeyDown}
          onClick={(e) => e.stopPropagation()}
          autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
          className="comp-image-editor-layer-item__rename flex-1 min-w-0 h-5 px-1 text-sm bg-input/10 border border-border rounded outline-none"
        />
      ) : (
        <span
          className="comp-image-editor-layer-item__name flex-1 min-w-0 truncate text-sm"
          onDoubleClick={handleDoubleClick}
        >
          {node.name}
        </span>
      )}

      {/* Lock toggle (visible on hover) */}
      <button
        className="comp-image-editor-layer-item__lock shrink-0 w-5 h-5 flex items-center justify-center rounded hover:bg-foreground/10 opacity-0 group-hover:opacity-30"
        onClick={(e) => {
          e.stopPropagation();
          onToggleLock();
        }}
      >
        {node.locked ? (
          <Lock className="w-3 h-3" />
        ) : (
          <Unlock className="w-3 h-3" />
        )}
      </button>
    </div>
  );
}
