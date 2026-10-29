import { useCallback, useEffect, useRef, useState } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  MarkerType,
  useReactFlow,
  type Node,
  type Edge,
  type NodeProps,
  type OnNodesChange,
  type OnEdgesChange,
  type OnConnect,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useDarkTheme } from "@/ui/useDarkTheme";
import type { Architecture, ArchitectureNode, ComponentKind } from "../types";
import { component } from "./component-catalog";

type ServiceNode = Node<
  ArchitectureNode & {
    highlighted?: boolean;
    changed?: boolean;
    failed?: boolean;
  },
  "service"
>;
const glyphs: Record<ComponentKind, string> = {
  client: "◎",
  edge: "⑂",
  service: "⌘",
  database: "▤",
  cache: "ϟ",
  queue: "≋",
  worker: "⚙",
  observer: "◉",
};
function Service({ data }: NodeProps<ServiceNode>) {
  return (
    <div
      className={`sd-node sd-node-${data.kind}${data.changed ? " is-new" : ""}${data.highlighted ? " is-flowing" : ""}${data.failed ? " is-failed" : ""}`}
    >
      <Handle type="target" position={Position.Left} />
      <span className="sd-node-glyph" aria-hidden="true">
        {glyphs[data.kind]}
      </span>
      <span>
        <small>
          {data.group ? `${data.group} · ` : ""}
          {data.kind}
        </small>
        <strong>{data.label}</strong>
      </span>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { service: Service };
const asNodes = (graph: Architecture): ServiceNode[] =>
  graph.nodes.map((node) => ({
    id: node.id,
    type: "service",
    position: { x: node.x, y: node.y },
    data: node,
  }));
const asEdges = (graph: Architecture): Edge[] =>
  graph.edges.map((edge) => ({
    ...edge,
    type: "smoothstep",
    animated: edge.async,
    markerEnd: { type: MarkerType.ArrowClosed },
    style: { strokeDasharray: edge.async ? "5 5" : undefined },
    data: { async: !!edge.async },
  }));
function snapshot(nodes: ServiceNode[], edges: Edge[]): Architecture {
  return {
    nodes: nodes.map((n) => ({
      id: n.id,
      label: n.data.label,
      kind: n.data.kind,
      x: n.position.x,
      y: n.position.y,
      purpose: n.data.purpose,
      why: n.data.why,
      failure: n.data.failure,
      alternatives: n.data.alternatives,
      avoid: n.data.avoid,
      ...(n.data.group ? { group: n.data.group } : {}),
    })),
    edges: edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      label: String(e.label ?? "request"),
      async: !!e.data?.async,
    })),
    path: [],
  };
}
const failures = [
  {
    id: "none",
    title: "Healthy path",
    target: "",
    detail:
      "Select a controlled failure to reason about the architecture. These are conceptual scenarios; no live traffic or measured performance is represented.",
  },
  {
    id: "app",
    title: "Application instance down",
    target: "app",
    detail:
      "Remove the unhealthy instance from routing. With a second healthy app, route new requests there; in-flight requests can still have unknown outcomes. Retries require deadlines and idempotency. A single-app stage has no spare app capacity.",
  },
  {
    id: "lag",
    title: "Replica lag",
    target: "replica",
    detail:
      "A replica may not contain the latest committed write. Keep capacity decisions and read-after-write operations on the primary, or use an explicit freshness guarantee. Replication lag is not safely hidden by returning a stale success.",
  },
  {
    id: "cache",
    title: "Cache unavailable",
    target: "cache",
    detail:
      "The backing database may be reachable but cannot necessarily absorb every miss. Bound fallback concurrency, coalesce fills, shed excess load, and recover gradually. A timeout does not establish that a key is absent.",
  },
  {
    id: "queue",
    title: "Queue backlog grows",
    target: "queue",
    detail:
      "Work is accepted faster than workers can complete it. Watch age of oldest work, bound admission, scale workers within downstream limits, and isolate poison messages. More queue storage only delays an unbounded overload.",
  },
  {
    id: "overload",
    title: "Traffic overload",
    target: "lb",
    detail:
      "Protect useful work with admission control, concurrency limits, retry budgets, and explicit overload responses. Autoscaling takes time and does not remove database limits. Avoid multiplying retries at every layer.",
  },
];
interface Props {
  graph: Architecture;
  added?: string[];
  editable?: boolean;
  onSave?: (graph: Architecture) => void;
  title?: string;
}
function Canvas({
  graph,
  added = [],
  editable = false,
  onSave,
  title = "Architecture explorer",
}: Props) {
  const [nodes, setNodes] = useState<ServiceNode[]>(() => asNodes(graph));
  const [edges, setEdges] = useState<Edge[]>(() => asEdges(graph));
  const [selected, setSelected] = useState<string>(
    graph.nodes.find((n) => n.kind === "service")?.id ??
      graph.nodes[0]?.id ??
      "",
  );
  const [failure, setFailure] = useState("none");
  const [replay, setReplay] = useState(-1);
  const [catalog, setCatalog] = useState<ComponentKind>("service");
  const [selectedEdge, setSelectedEdge] = useState("");
  const [message, setMessage] = useState("");
  const history = useRef<Architecture[]>([]),
    future = useRef<Architecture[]>([]),
    latest = useRef(graph);
  const [, refreshHistory] = useState(0);
  const wrapper = useRef<HTMLDivElement>(null);
  const dark = useDarkTheme();
  const { fitView, screenToFlowPosition } = useReactFlow();
  useEffect(() => {
    setNodes(asNodes(graph));
    history.current = [];
    future.current = [];
    latest.current = graph;
    refreshHistory((n) => n + 1);
    setEdges(asEdges(graph));
    setFailure("none");
    setReplay(-1);
    setSelected(
      graph.nodes.find((n) => n.kind === "service")?.id ??
        graph.nodes[0]?.id ??
        "",
    );
    const timer = window.setTimeout(
      () => void fitView({ padding: 0.16, duration: 0 }),
      60,
    );
    return () => clearTimeout(timer);
  }, [graph, fitView]);
  useEffect(() => {
    if (replay < 0) return;
    const timer = window.setTimeout(
      () => setReplay((i) => (i + 1 >= graph.path.length ? -1 : i + 1)),
      1050,
    );
    return () => clearTimeout(timer);
  }, [replay, graph.path]);
  const persist = useCallback(
    (nextNodes: ServiceNode[], nextEdges: Edge[]) => {
      const next = snapshot(nextNodes, nextEdges);
      if (JSON.stringify(next) !== JSON.stringify(latest.current)) {
        history.current = [...history.current.slice(-29), latest.current];
        future.current = [];
        latest.current = next;
        refreshHistory((n) => n + 1);
      }
      onSave?.(next);
    },
    [onSave],
  );
  const travel = (direction: "undo" | "redo") => {
    const from = direction === "undo" ? history : future,
      to = direction === "undo" ? future : history;
    const previous = from.current.pop();
    if (!previous) return;
    to.current.push(latest.current);
    latest.current = previous;
    setNodes(asNodes(previous));
    setEdges(asEdges(previous));
    setSelected(previous.nodes[0]?.id ?? "");
    refreshHistory((n) => n + 1);
    onSave?.(previous);
  };
  const onNodesChange: OnNodesChange<ServiceNode> = useCallback(
    (changes) => {
      const next = applyNodeChanges(changes, nodes);
      setNodes(next);
      // Arrow-key moves need the same persistence as a mouse drag.
      if (
        changes.some((change) => change.type === "position" && !change.dragging)
      )
        persist(next, edges);
    },
    [nodes, edges, persist],
  );
  const onEdgesChange: OnEdgesChange = useCallback(
    (changes) => setEdges((current) => applyEdgeChanges(changes, current)),
    [],
  );
  const onConnect: OnConnect = useCallback(
    (connection) => {
      if (edges.length >= 100) {
        setMessage("This practice canvas supports up to 100 connections.");
        return;
      }
      const next = addEdge(
        {
          ...connection,
          id: `edge-${crypto.randomUUID()}`,
          label: "request",
          type: "smoothstep",
          markerEnd: { type: MarkerType.ArrowClosed },
        },
        edges,
      );
      setEdges(next);
      persist(nodes, next);
    },
    [edges, nodes, persist],
  );
  const chosen = nodes.find((n) => n.id === selected);
  const chosenEdge = edges.find((e) => e.id === selectedEdge) ?? edges[0];
  const updateEdge = (patch: Partial<Edge>) => {
    if (!chosenEdge) return;
    const next = edges.map((e) =>
      e.id === chosenEdge.id ? { ...e, ...patch } : e,
    );
    setEdges(next);
    persist(nodes, next);
  };
  const scenario = failures.find((f) => f.id === failure) ?? failures[0];
  const activeEdge = replay >= 0 ? graph.path[replay] : undefined;
  const liveNodes = nodes.map((n) => ({
    ...n,
    data: {
      ...n.data,
      changed: added.includes(n.id),
      failed: scenario.target === n.id,
      highlighted:
        !!activeEdge &&
        edges.some(
          (e) =>
            e.id === activeEdge && (e.source === n.id || e.target === n.id),
        ),
    },
  }));
  const liveEdges = edges.map((e) => ({
    ...e,
    animated: e.id === activeEdge || !!e.data?.async,
    className: e.id === activeEdge ? "sd-active-edge" : undefined,
  }));
  const fullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (wrapper.current?.requestFullscreen)
        await wrapper.current.requestFullscreen();
      else setMessage("Fullscreen is unavailable in this browser.");
    } catch {
      setMessage("Fullscreen could not be opened in this browser.");
    }
  };
  const add = (position?: { x: number; y: number }) => {
    if (nodes.length >= 40) {
      setMessage("This practice canvas supports up to 40 components.");
      return;
    }
    const id = `node-${crypto.randomUUID()}`;
    const data = component(
      id,
      `New ${catalog}`,
      catalog,
      position?.x ?? (nodes.length % 4) * 260,
      position?.y ?? Math.floor(nodes.length / 4) * 180,
      "Describe the requirement that justifies this component.",
    );
    const next = [
      ...nodes,
      {
        id,
        type: "service" as const,
        position: { x: data.x, y: data.y },
        data,
      },
    ];
    setNodes(next);
    setSelected(id);
    persist(next, edges);
    void fitView({ padding: 0.2 });
  };
  const remove = () => {
    const next = nodes.filter((n) => n.id !== selected),
      links = edges.filter(
        (e) => e.source !== selected && e.target !== selected,
      );
    setNodes(next);
    setEdges(links);
    setSelected(next[0]?.id ?? "");
    persist(next, links);
  };
  return (
    <div ref={wrapper} className="sd-canvas-card">
      <div className="sd-canvas-toolbar">
        <div>
          <span className="sd-live-dot" />
          <strong>{title}</strong>
          <small>{editable ? "EDIT MODE" : "EXPLORE MODE"}</small>
        </div>
        <button
          onClick={fullscreen}
          aria-label="Toggle architecture fullscreen"
        >
          ⛶ Fullscreen
        </button>
      </div>
      {editable && (
        <div className="sd-canvas-tools">
          <label>
            Component{" "}
            <select
              value={catalog}
              onChange={(e) => setCatalog(e.target.value as ComponentKind)}
            >
              {Object.keys(glyphs).map((kind) => (
                <option key={kind}>{kind}</option>
              ))}
            </select>
          </label>
          <button
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(
                "application/archmotive-component",
                catalog,
              );
              e.dataTransfer.effectAllowed = "copy";
            }}
            onClick={() => add()}
          >
            + Add component
          </button>
          <button
            disabled={!history.current.length}
            onClick={() => travel("undo")}
          >
            Undo
          </button>
          <button
            disabled={!future.current.length}
            onClick={() => travel("redo")}
          >
            Redo
          </button>
          <span>Connect the handles. Drag a component to move it.</span>
        </div>
      )}
      <div
        className="sd-canvas-surface"
        aria-label="Interactive system architecture"
        onDragOver={
          editable
            ? (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
              }
            : undefined
        }
        onDrop={
          editable
            ? (e) => {
                e.preventDefault();
                if (
                  e.dataTransfer.getData("application/archmotive-component") ===
                  catalog
                )
                  add(screenToFlowPosition({ x: e.clientX, y: e.clientY }));
              }
            : undefined
        }
      >
        <ReactFlow
          nodes={liveNodes}
          edges={liveEdges}
          nodeTypes={nodeTypes}
          onNodesChange={editable ? onNodesChange : undefined}
          onEdgesChange={editable ? onEdgesChange : undefined}
          onConnect={editable ? onConnect : undefined}
          onNodeClick={(_, node) => setSelected(node.id)}
          onNodeDragStop={(_, node) =>
            persist(
              nodes.map((n) =>
                n.id === node.id ? { ...n, position: node.position } : n,
              ),
              edges,
            )
          }
          onDelete={({ nodes: deleted, edges: removed }) =>
            persist(
              nodes.filter((n) => !deleted.some((d) => d.id === n.id)),
              edges.filter(
                (e) =>
                  !removed.some((r) => r.id === e.id) &&
                  !deleted.some((n) => e.source === n.id || e.target === n.id),
              ),
            )
          }
          nodesDraggable={editable}
          nodesConnectable={editable}
          edgesReconnectable={false}
          elementsSelectable
          deleteKeyCode={editable ? ["Backspace", "Delete"] : null}
          fitView
          fitViewOptions={{ padding: 0.18 }}
          minZoom={0.18}
          maxZoom={1.8}
          colorMode={dark ? "dark" : "light"}
          proOptions={{ hideAttribution: false }}
          aria-label="Architecture diagram. Use Tab to focus a component, Enter to select, and arrow keys to move in edit mode."
          onSelectionChange={({ nodes: chosenNodes }) => {
            if (chosenNodes[0]) setSelected(chosenNodes[0].id);
          }}
        >
          <Background gap={22} size={1} />
          <Controls showInteractive={false} />
          <MiniMap pannable zoomable nodeColor="var(--am-accent)" />
        </ReactFlow>
        {!nodes.length && (
          <p className="sd-canvas-empty">
            Add a component to begin your architecture.
          </p>
        )}
      </div>
      <div className="sd-flow-legend">
        <span>→ Synchronous</span>
        <span>⇢ Asynchronous</span>
        {added.length > 0 && <span>◌ Added this stage</span>}
        {!editable && (
          <button
            disabled={!graph.path.length || replay >= 0}
            onClick={() => setReplay(0)}
          >
            {replay >= 0
              ? `Tracing ${replay + 1}/${graph.path.length}…`
              : "↻ Replay request flow"}
          </button>
        )}
      </div>
      <div className="sd-inspector">
        <label>
          Inspect component
          <select
            aria-label="Inspect architecture component"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            {nodes.length === 0 && <option value="">No components</option>}
            {nodes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.data.label}
              </option>
            ))}
          </select>
        </label>
        {chosen && (
          <>
            <div className="sd-inspector-heading">
              <span aria-hidden="true">{glyphs[chosen.data.kind]}</span>
              {editable ? (
                <input
                  aria-label="Component label"
                  maxLength={80}
                  value={chosen.data.label}
                  onChange={(e) => {
                    const next = nodes.map((n) =>
                      n.id === selected
                        ? { ...n, data: { ...n.data, label: e.target.value } }
                        : n,
                    );
                    setNodes(next);
                    persist(next, edges);
                  }}
                />
              ) : (
                <h4>{chosen.data.label}</h4>
              )}
              {editable && <button onClick={remove}>Remove</button>}
            </div>
            <p>{chosen.data.purpose}</p>
            {editable && (
              <label>
                Component group / region
                <input
                  maxLength={80}
                  value={chosen.data.group ?? ""}
                  placeholder="e.g. Region A or checkout"
                  onChange={(e) => {
                    const next = nodes.map((n) =>
                      n.id === selected
                        ? { ...n, data: { ...n.data, group: e.target.value } }
                        : n,
                    );
                    setNodes(next);
                    persist(next, edges);
                  }}
                />
              </label>
            )}
            <dl>
              <dt>Why it exists</dt>
              <dd>{chosen.data.why}</dd>
              <dt>Failure mode</dt>
              <dd>{chosen.data.failure}</dd>
              <dt>Alternatives</dt>
              <dd>{chosen.data.alternatives}</dd>
              <dt>When to avoid</dt>
              <dd>{chosen.data.avoid}</dd>
            </dl>
            <a
              className="sd-text-link"
              href={
                chosen.data.kind === "client" || chosen.data.kind === "service"
                  ? "/system-design/learn/request-journey"
                  : "/system-design/hld/scale-from-zero"
              }
            >
              Explore the related lesson →
            </a>
          </>
        )}
      </div>
      {editable && edges.length > 0 && (
        <div className="sd-connection-editor">
          <label>
            Inspect connection
            <select
              value={chosenEdge?.id ?? ""}
              onChange={(e) => setSelectedEdge(e.target.value)}
            >
              {edges.map((e) => (
                <option key={e.id} value={e.id}>
                  {nodes.find((n) => n.id === e.source)?.data.label} →{" "}
                  {nodes.find((n) => n.id === e.target)?.data.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Connection label
            <input
              maxLength={80}
              value={String(chosenEdge?.label ?? "")}
              onChange={(e) => updateEdge({ label: e.target.value })}
            />
          </label>
          <label className="sd-checkbox">
            <input
              type="checkbox"
              checked={!!chosenEdge?.data?.async}
              onChange={(e) =>
                updateEdge({
                  data: { async: e.target.checked },
                  animated: e.target.checked,
                  style: {
                    strokeDasharray: e.target.checked ? "5 5" : undefined,
                  },
                })
              }
            />{" "}
            Asynchronous delivery
          </label>
          <button
            onClick={() => {
              const next = edges.filter((e) => e.id !== chosenEdge?.id);
              setEdges(next);
              persist(nodes, next);
            }}
          >
            Remove connection
          </button>
        </div>
      )}
      {!editable && (
        <div className="sd-failure">
          <label>
            Conceptual failure simulation
            <select
              value={failure}
              onChange={(e) => setFailure(e.target.value)}
            >
              {failures
                .filter(
                  (f) => !f.target || nodes.some((n) => n.id === f.target),
                )
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title}
                  </option>
                ))}
            </select>
          </label>
          <p role="status">{scenario.detail}</p>
        </div>
      )}
      {message && (
        <p className="sd-notice" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
export default function ArchitectureCanvas(props: Props) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}
