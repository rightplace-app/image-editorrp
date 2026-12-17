import { useState, useEffect, useMemo } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Copy, Paintbrush, SlidersHorizontal, Crop, Scaling, Pencil, Pipette, Clock, BarChart3, Spline, RotateCw, Maximize, FileOutput, Layers, ChevronRight, MessageSquare, Type, BoxSelect, Sparkles, FileImage } from "lucide-react";
import { ScrollArea } from "@rightplace/ui";
import { pathBasename, pathDirname } from "../lib/path-utils.js";
import { imageEditorInfoAtom } from "../stores/stubs.js";
import { imageEditorActiveToolAtom, imageEditorPanelContainersAtom, type ActiveTool } from "../stores/imageEditorAtoms.js";

// ── Tool metadata ────────────────────────────────────────────────────

const TOOL_META: { id: string; toolId: ActiveTool; label: string; icon: React.ComponentType<{ size?: number; className?: string }> }[] = [
  { id: "adjustments", toolId: "adjustments", label: "Adjustments", icon: SlidersHorizontal },
  { id: "crop",        toolId: "crop",        label: "Crop",        icon: Crop },
  { id: "resize",      toolId: "resize",      label: "Resize",      icon: Scaling },
  { id: "rotate",      toolId: "rotate",      label: "Rotate",      icon: RotateCw },
  { id: "skew",        toolId: "skew",        label: "Skew",        icon: Maximize },
  { id: "draw",        toolId: "draw",        label: "Draw",        icon: Pencil },
  { id: "eyedropper",  toolId: "eyedropper",  label: "Eyedropper",  icon: Pipette },
  { id: "levels",      toolId: "levels",      label: "Levels",      icon: BarChart3 },
  { id: "curves",      toolId: "curves",      label: "Curves",      icon: Spline },
  { id: "annotate",   toolId: "annotate",    label: "Annotate",    icon: MessageSquare },
  { id: "text",       toolId: "text",        label: "Text",        icon: Type },
  { id: "select",     toolId: "select",      label: "Select",      icon: BoxSelect },
  { id: "ai",         toolId: "ai",          label: "AI",          icon: Sparkles },
  { id: "export",      toolId: "export",      label: "Export",      icon: FileOutput },
  { id: "history",     toolId: "history",      label: "History",     icon: Clock },
];

// ── File Info ────────────────────────────────────────────────────────

function FileInfoContent() {
  const info = useAtomValue(imageEditorInfoAtom);

  if (!info) {
    return (
      <div className="comp-image-editor-panel__file-empty flex flex-col items-center justify-center py-6 px-3">
        <p className="comp-image-editor-panel__file-empty-msg text-sm opacity-50">No image loaded</p>
      </div>
    );
  }

  const filename = pathBasename(info.filePath);
  const ext = filename.split(".").pop()?.toUpperCase() ?? "";
  const parentPath = pathDirname(info.filePath);

  return (
    <div className="comp-image-editor-panel__file-info flex flex-col px-3 py-2 gap-1">
      <p className="comp-image-editor-panel__file-name font-medium tracking-tight truncate">{filename}</p>
      <div className="comp-image-editor-panel__file-path-row flex items-center gap-1 min-w-0">
        <p className="comp-image-editor-panel__file-path text-sm opacity-70 truncate flex-1">{parentPath}</p>
        <button
          onClick={() => navigator.clipboard.writeText(info.filePath)}
          title="Copy full path"
          className="comp-image-editor-panel__copy-path shrink-0 flex items-center justify-center w-5 h-5 rounded opacity-50 hover:opacity-80 hover:bg-foreground/5"
        >
          <Copy size={11} />
        </button>
      </div>
      <table className="comp-image-editor-panel__file-table w-full text-sm mt-1">
        <tbody>
          <tr className="comp-image-editor-panel__file-row">
            <td className="comp-image-editor-panel__file-key py-0.5 pr-3 opacity-70">Format</td>
            <td className="comp-image-editor-panel__file-val py-0.5 text-right">{ext}</td>
          </tr>
          <tr className="comp-image-editor-panel__file-row">
            <td className="comp-image-editor-panel__file-key py-0.5 pr-3 opacity-70">Canvas</td>
            <td className="comp-image-editor-panel__file-val py-0.5 text-right tabular-nums">{info.dims.w} × {info.dims.h}</td>
          </tr>
          <tr className="comp-image-editor-panel__file-row">
            <td className="comp-image-editor-panel__file-key py-0.5 pr-3 opacity-70">Zoom</td>
            <td className="comp-image-editor-panel__file-val py-0.5 text-right tabular-nums">{Math.round(info.zoom * 100)}%</td>
          </tr>
          <tr className="comp-image-editor-panel__file-row">
            <td className="comp-image-editor-panel__file-key py-0.5 pr-3 opacity-70">Status</td>
            <td className="comp-image-editor-panel__file-val py-0.5 text-right">
              {info.isDirty ? (
                <span className="comp-image-editor-panel__file-status comp-image-editor-panel__file-status--dirty text-amber-400">Modified</span>
              ) : (
                <span className="comp-image-editor-panel__file-status opacity-70">Saved</span>
              )}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

// ── Main Widget ──────────────────────────────────────────────────────

export default function ImageEditorPanel() {
  const info = useAtomValue(imageEditorInfoAtom);
  const activeTool = useAtomValue(imageEditorActiveToolAtom);
  const setContainers = useSetAtom(imageEditorPanelContainersAtom);

  // Create stable container divs for each tool section + layers
  const portalContainers = useMemo(() => {
    const map = new Map<string, HTMLDivElement>();
    for (const t of TOOL_META) {
      const div = document.createElement("div");
      div.className = "min-w-0";
      map.set(t.id, div);
    }
    // Layers container (always visible, not tool-specific)
    const layersDiv = document.createElement("div");
    layersDiv.className = "min-w-0";
    map.set("layers", layersDiv);
    return map;
  }, []);

  // Register portal containers in atom
  useEffect(() => {
    setContainers(portalContainers);
    return () => setContainers(new Map());
  }, [portalContainers, setContainers]);

  // File info collapsed state (session-only — widget panels have no ctx)
  const [infoCollapsed, setInfoCollapsed] = useState(false);

  // Layers panel collapsed state (session-only — widget panels have no ctx)
  const [layersCollapsed, setLayersCollapsed] = useState(false);

  const activeMeta = activeTool ? TOOL_META.find((t) => t.toolId === activeTool) : null;

  // Empty state
  if (!info) {
    return (
      <div className="comp-image-editor-panel comp-image-editor-panel--empty h-full flex flex-col items-center justify-center px-4 text-center">
        <Paintbrush size={32} className="comp-image-editor-panel__empty-icon opacity-70 mb-2" />
        <p className="comp-image-editor-panel__empty-msg text-sm opacity-70">Open an image to see editor info</p>
      </div>
    );
  }

  return (
    <div className="comp-image-editor-panel h-full flex flex-col min-w-0">
      {/* File info — collapsible */}
      <div className="comp-image-editor-panel__section comp-image-editor-panel__section--file">
        <button
          onClick={() => setInfoCollapsed((c) => !c)}
          className={`comp-image-editor-panel__section-header ${infoCollapsed ? "comp-image-editor-panel__section-header--collapsed" : ""} flex items-center gap-1.5 px-2 py-1.5 w-full min-w-0`}
        >
          <ChevronRight size={12} className={`comp-image-editor-panel__section-chevron shrink-0 opacity-40 transition-transform ${infoCollapsed ? "" : "rotate-90"}`} />
          <FileImage size={12} className="comp-image-editor-panel__section-icon shrink-0 opacity-50" />
          <span className="comp-image-editor-panel__section-title nav-section-title truncate">File Info</span>
        </button>
        {!infoCollapsed && <FileInfoContent />}
      </div>

      {/* Layers section — collapsible */}
      <div className="comp-image-editor-panel__section comp-image-editor-panel__section--layers border-t border-border/40">
        <button
          onClick={() => setLayersCollapsed((c) => !c)}
          className={`comp-image-editor-panel__section-header ${layersCollapsed ? "comp-image-editor-panel__section-header--collapsed" : ""} flex items-center gap-1.5 px-2 py-1.5 w-full min-w-0`}
        >
          <ChevronRight size={12} className={`comp-image-editor-panel__section-chevron shrink-0 opacity-40 transition-transform ${layersCollapsed ? "" : "rotate-90"}`} />
          <Layers size={12} className="comp-image-editor-panel__section-icon shrink-0 opacity-50" />
          <span className="comp-image-editor-panel__section-title nav-section-title truncate">Layers</span>
        </button>
        {!layersCollapsed && (
          <div
            ref={(el) => {
              const container = portalContainers.get("layers");
              if (el && container && !el.contains(container)) {
                el.appendChild(container);
              }
            }}
            className="comp-image-editor-panel__layers-host min-w-0"
          />
        )}
      </div>

      {/* Active tool panel */}
      {activeMeta && (
        <>
          <div className="comp-image-editor-panel__tool-header flex items-center gap-1.5 px-3 py-1.5 border-t border-border/40">
            <activeMeta.icon size={12} className="comp-image-editor-panel__tool-icon shrink-0 opacity-50" />
            <span className="comp-image-editor-panel__tool-title nav-section-title truncate">{activeMeta.label}</span>
          </div>
          <ScrollArea overflowX="hidden" overflowY="scroll" autoHide="leave" className="comp-image-editor-panel__tool-scroll flex-1 min-h-0">
            <div
              ref={(el) => {
                const container = portalContainers.get(activeMeta.id);
                if (el && container && !el.contains(container)) {
                  el.appendChild(container);
                }
              }}
              key={activeMeta.id}
              className="comp-image-editor-panel__tool-host min-w-0"
            />
          </ScrollArea>
        </>
      )}

      {/* Hidden containers for inactive tools (keeps portal React trees alive) */}
      <div className="comp-image-editor-panel__hidden-hosts" style={{ display: "none" }}>
        {TOOL_META.filter((t) => t.toolId !== activeTool).map((t) => (
          <div
            key={t.id}
            className="comp-image-editor-panel__hidden-host"
            ref={(el) => {
              const container = portalContainers.get(t.id);
              if (el && container && !el.contains(container)) {
                el.appendChild(container);
              }
            }}
          />
        ))}
      </div>
    </div>
  );
}
