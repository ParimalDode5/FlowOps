import { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  useReactFlow
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ArrowLeft,
  Save,
  UploadCloud,
  CheckCircle2,
  Eye,
  Undo2,
  Redo2,
  RotateCcw,
  Maximize2,
  Minimize2,
  LayoutGrid,
  Scan,
  ZoomIn,
  ZoomOut,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Search,
  AlertCircle,
  X,
  Settings2,
  GripVertical,
  PlayCircle,
  GitFork,
  UserCheck,
  Zap,
  Flag,
  Plus
} from 'lucide-react';
import {
  saveWorkflowDraftApi,
  publishWorkflowApi,
  previewWorkflowApi
} from '../../services/ops.service';
import { useToast } from '../../context/ToastContext';
import { extractErrorMessage } from '../../services/api';
import ConfirmDialog from '../ui/ConfirmDialog';
import StatusBadge from '../ui/StatusBadge';
import { WORKFLOW_NODE_TYPES, NodeDisplayContext } from './WorkflowNodes';
import WorkflowNodeInspector from './WorkflowNodeInspector';
import { formatDateTime, formatLabel } from '../../utils/formatters';
import {
  NODE_LIBRARY_GROUPS,
  buildNodeDataFromPreset,
  toReactFlowNodes,
  toReactFlowEdges,
  fromReactFlowGraph,
  autoArrangeGraph,
  validateGraphClientSide
} from '../../utils/workflowGraphUtils';

const GROUP_ICON = {
  triggers: PlayCircle,
  logic: GitFork,
  approval: UserCheck,
  actions: Zap,
  terminals: Flag
};

const GROUP_COLOR = {
  triggers: 'border-indigo-200 bg-indigo-50/70 text-indigo-800 hover:bg-indigo-50',
  logic: 'border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-50',
  approval: 'border-blue-200 bg-blue-50/70 text-blue-800 hover:bg-blue-50',
  actions: 'border-violet-200 bg-violet-50/70 text-violet-800 hover:bg-violet-50',
  terminals: 'border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-50'
};

function resolveInitialGraph(workflow) {
  if (workflow?.draft?.graph?.nodes?.length > 0) return workflow.draft.graph;
  if (workflow?.graph?.nodes?.length > 0) return workflow.graph;
  return workflow?.defaultGraph || { nodes: [], edges: [] };
}

function EditorInner({
  workflow,
  basePayload,
  members = [],
  onUpdated,
  fullScreenLayout = false,
  backTarget = '/workflows',
  detailsTarget = null,
  onNavigateBack = null
}) {
  const { showToast } = useToast();
  const wrapperRef = useRef(null);
  const designerRootRef = useRef(null);
  const reactFlow = useReactFlow();
  const wfType = workflow.workflowType;

  const [nodes, setNodes, onNodesChange] = useNodesState(() =>
    toReactFlowNodes(resolveInitialGraph(workflow).nodes)
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState(() =>
    toReactFlowEdges(resolveInitialGraph(workflow).edges)
  );
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [history, setHistory] = useState({ past: [], future: [] });
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState(
    workflow?.draft?.updatedAt || workflow?.publishedAt || workflow?.updatedAt || null
  );

  // Responsive & panel layout states
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440
  );
  const isCompact = viewportWidth < 1024;
  const [leftOpen, setLeftOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [rightOpen, setRightOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [leftWidth, setLeftWidth] = useState(248);
  const [rightWidth, setRightWidth] = useState(328);
  const [nodeSearch, setNodeSearch] = useState('');
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState(false);

  // Action & modal states
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validationBanner, setValidationBanner] = useState(null);
  const [diagnosticErrors, setDiagnosticErrors] = useState([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [confirmSwitchToGraph, setConfirmSwitchToGraph] = useState(false);
  const [pendingNavTarget, setPendingNavTarget] = useState(null);

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  const memberNameByUserId = useMemo(
    () => new Map(activeMembers.map((m) => [String(m.userId), m.name])),
    [activeMembers]
  );

  // Reset editor graph when switching workflows (or initial load of another workflow ID)
  useEffect(() => {
    const src = resolveInitialGraph(workflow);
    setNodes(toReactFlowNodes(src.nodes));
    setEdges(toReactFlowEdges(src.edges));
    setSelectedNodeId(null);
    setHistory({ past: [], future: [] });
    setHasUnsavedChanges(false);
    setValidationBanner(null);
    setDiagnosticErrors([]);
    setLastSavedAt(
      workflow?.draft?.updatedAt || workflow?.publishedAt || workflow?.updatedAt || null
    );
  }, [workflow?._id, setNodes, setEdges]);

  // Fit view initially after mounting workflow graph
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        reactFlow.fitView({ padding: 0.2, duration: 200 });
      } catch {
        // Safe in jsdom tests
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [workflow?._id, reactFlow]);

  // Track window resize & canvas ResizeObserver
  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !wrapperRef.current) return undefined;
    const ro = new ResizeObserver(() => {
      // Trigger React Flow viewport sync on container dimension changes
    });
    ro.observe(wrapperRef.current);
    return () => ro.disconnect();
  }, []);

  // Warn on browser unload when unsaved changes exist
  useEffect(() => {
    const onBeforeUnload = (e) => {
      if (!hasUnsavedChanges) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedChanges]);

  // Clear selection with Escape
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setSelectedNodeId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Sync browser fullscreen listener
  useEffect(() => {
    const onFsChange = () => {
      setIsBrowserFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const pushSnapshot = useCallback(
    (nextNodes, nextEdges) => {
      setHistory((prev) => ({
        past: [...prev.past.slice(-20), { nodes, edges }],
        future: []
      }));
      setNodes(nextNodes);
      setEdges(nextEdges);
      setHasUnsavedChanges(true);
    },
    [nodes, edges, setNodes, setEdges]
  );

  // Live per-node validation computed softly for Inspector & highlighted when diagnostics active
  const liveValidation = useMemo(
    () =>
      validateGraphClientSide(
        nodes,
        edges,
        wfType,
        basePayload?.config || workflow?.config || {},
        activeMembers
      ),
    [nodes, edges, wfType, basePayload?.config, workflow?.config, activeMembers]
  );

  const diagnosticErrorNodeIds = useMemo(
    () => new Set(diagnosticErrors.map((e) => e.nodeId).filter(Boolean)),
    [diagnosticErrors]
  );

  const nodeDisplayContextValue = useMemo(
    () => ({
      errorNodeIds: diagnosticErrorNodeIds,
      memberNameByUserId
    }),
    [diagnosticErrorNodeIds, memberNameByUserId]
  );

  const handleNodesChange = useCallback(
    (changes) => {
      onNodesChange(changes);
      if (changes.some((c) => c.type === 'remove')) {
        setHasUnsavedChanges(true);
      }
    },
    [onNodesChange]
  );

  const handleEdgesChange = useCallback(
    (changes) => {
      onEdgesChange(changes);
      if (changes.some((c) => c.type === 'remove')) {
        setHasUnsavedChanges(true);
      }
    },
    [onEdgesChange]
  );

  const onConnect = useCallback(
    (connection) => {
      const label =
        connection.sourceHandle === 'true'
          ? 'True'
          : connection.sourceHandle === 'false'
          ? 'False'
          : connection.sourceHandle === 'approved'
          ? 'Approved'
          : connection.sourceHandle === 'rejected'
          ? 'Rejected'
          : '';
      const edgeId = `edge_${connection.source}_${connection.target}_${Date.now().toString(36)}`;
      const nextEdges = addEdge(
        {
          ...connection,
          id: edgeId,
          label,
          style: {
            stroke:
              connection.sourceHandle === 'false' || connection.sourceHandle === 'rejected'
                ? '#e11d48'
                : connection.sourceHandle === 'true' || connection.sourceHandle === 'approved'
                ? '#059669'
                : '#4f46e5',
            strokeWidth: 2
          }
        },
        edges
      );
      pushSnapshot(nodes, nextEdges);
    },
    [edges, nodes, pushSnapshot]
  );

  const addPresetNode = useCallback(
    (presetOrType, explicitPos = null) => {
      const nodeType = typeof presetOrType === 'string' ? presetOrType : presetOrType.type;

      // Prevent duplicate Trigger nodes
      if (nodeType === 'trigger') {
        const existingTrigger = nodes.find((n) => n.type === 'trigger');
        if (existingTrigger) {
          setSelectedNodeId(existingTrigger.id);
          setRightOpen(true);
          showToast(
            'Workflow graph allows only one Trigger node. Selected the existing Trigger.',
            'info'
          );
          return;
        }
      }

      const id = `node_${nodeType}_${Date.now().toString(36).slice(-5)}_${Math.random()
        .toString(36)
        .slice(2, 4)}`;
      const position = explicitPos || {
        x: nodeType === 'trigger' ? 80 : 280 + (nodes.length % 5) * 60,
        y: 120 + (nodes.length % 4) * 90
      };
      const newNode = {
        id,
        type: nodeType,
        position,
        data: buildNodeDataFromPreset(presetOrType, wfType, activeMembers)
      };

      pushSnapshot([...nodes, newNode], edges);
      setSelectedNodeId(id);
      setRightOpen(true);
      if (isCompact) setLeftOpen(false);
    },
    [nodes, edges, wfType, activeMembers, pushSnapshot, showToast, isCompact]
  );

  const handleDrop = (event) => {
    event.preventDefault();
    const rawPreset = event.dataTransfer.getData('application/flowops-node-preset');
    const rawType = event.dataTransfer.getData('application/flowops-node');
    let presetOrType = rawType;
    if (rawPreset) {
      try {
        presetOrType = JSON.parse(rawPreset);
      } catch {
        presetOrType = rawType;
      }
    }
    if (!presetOrType) return;

    let position = null;
    if (typeof reactFlow.screenToFlowPosition === 'function') {
      try {
        const projected = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
        if (projected && Number.isFinite(projected.x) && Number.isFinite(projected.y)) {
          position = projected;
        }
      } catch {
        position = null;
      }
    }
    if (!position) {
      const bounds = wrapperRef.current?.getBoundingClientRect();
      position = {
        x: bounds && bounds.width > 0 ? Math.max(40, event.clientX - bounds.left - 100) : 260,
        y: bounds && bounds.height > 0 ? Math.max(40, event.clientY - bounds.top - 40) : 160
      };
    }
    addPresetNode(presetOrType, position);
  };

  const handleUndo = () => {
    if (history.past.length === 0) return;
    const previous = history.past[history.past.length - 1];
    setHistory({
      past: history.past.slice(0, -1),
      future: [{ nodes, edges }, ...history.future]
    });
    setNodes(previous.nodes);
    setEdges(previous.edges);
    setHasUnsavedChanges(true);
  };

  const handleRedo = () => {
    if (history.future.length === 0) return;
    const next = history.future[0];
    setHistory({
      past: [...history.past, { nodes, edges }],
      future: history.future.slice(1)
    });
    setNodes(next.nodes);
    setEdges(next.edges);
    setHasUnsavedChanges(true);
  };

  const handleAutoArrange = () => {
    const arranged = autoArrangeGraph(nodes, edges);
    pushSnapshot(arranged, edges);
    setTimeout(() => {
      try {
        reactFlow.fitView({ padding: 0.2, duration: 250 });
      } catch {
        // Safe in jsdom
      }
    }, 30);
    showToast('Nodes arranged left-to-right', 'info');
  };

  const handleFitView = () => {
    try {
      reactFlow.fitView({ padding: 0.2, duration: 250 });
    } catch {
      // Safe in jsdom
    }
  };

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && designerRootRef.current?.requestFullscreen) {
        await designerRootRef.current.requestFullscreen();
      } else if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial in restricted environments
    }
  };

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;

  const updateSelectedNode = (patch) => {
    if (!selectedNode) return;
    setNodes((nds) =>
      nds.map((n) =>
        n.id === selectedNode.id
          ? {
              ...n,
              data: {
                ...n.data,
                ...patch,
                config: patch.config ? { ...(n.data?.config || {}), ...patch.config } : n.data?.config
              }
            }
          : n
      )
    );
    setHasUnsavedChanges(true);
  };

  const duplicateSelectedNode = () => {
    if (!selectedNode) return;
    if (selectedNode.type === 'trigger') {
      showToast('A workflow can only have one Trigger node.', 'error');
      return;
    }
    const copyId = `node_${selectedNode.type}_${Date.now().toString(36).slice(-5)}`;
    const copy = {
      ...selectedNode,
      id: copyId,
      position: { x: selectedNode.position.x + 50, y: selectedNode.position.y + 50 },
      data: JSON.parse(JSON.stringify(selectedNode.data))
    };
    pushSnapshot([...nodes, copy], edges);
    setSelectedNodeId(copyId);
  };

  const deleteSelectedNode = () => {
    if (!selectedNode) return;
    const nextNodes = nodes.filter((n) => n.id !== selectedNode.id);
    const nextEdges = edges.filter(
      (e) => e.source !== selectedNode.id && e.target !== selectedNode.id
    );
    pushSnapshot(nextNodes, nextEdges);
    setSelectedNodeId(null);
  };

  const handleResetToDefault = () => {
    if (!workflow?.defaultGraph) return;
    const cleanNodes = toReactFlowNodes(workflow.defaultGraph.nodes);
    const cleanEdges = toReactFlowEdges(workflow.defaultGraph.edges);
    pushSnapshot(cleanNodes, cleanEdges);
    setSelectedNodeId(null);
    setDiagnosticErrors([]);
    setValidationBanner(null);
    setTimeout(() => {
      try {
        reactFlow.fitView({ padding: 0.2, duration: 250 });
      } catch {
        // Safe in jsdom
      }
    }, 30);
    showToast('Generated clean graph from Linear Stages (unsaved draft)', 'info');
  };

  const buildGraphRequestPayload = () => {
    const { approvalStages: _ignoredLinearStages, ...sharedBase } = basePayload || {};
    return {
      ...sharedBase,
      executionMode: 'graph',
      graph: fromReactFlowGraph(nodes, edges)
    };
  };

  const focusDiagnosticNode = (nodeId) => {
    if (!nodeId) return;
    setSelectedNodeId(nodeId);
    setRightOpen(true);
    try {
      reactFlow.fitView({ nodes: [{ id: nodeId }], duration: 250, padding: 0.5 });
    } catch {
      // Safe in jsdom
    }
  };

  const handleValidateGraph = async () => {
    setValidating(true);
    setValidationBanner(null);
    try {
      await previewWorkflowApi(workflow._id, buildGraphRequestPayload());
      setDiagnosticErrors([]);
      setValidationBanner({
        ok: true,
        text: 'Graph topology, branches, and approvers are valid and ready to publish.'
      });
      showToast('Workflow graph validated cleanly', 'success');
    } catch (err) {
      const msg = extractErrorMessage(err, 'Graph validation failed');
      const clientIssues = liveValidation.errors;
      setDiagnosticErrors(
        clientIssues.length > 0 ? clientIssues : [{ id: 'backend_err', nodeId: null, message: msg }]
      );
      setValidationBanner({ ok: false, text: msg });
      showToast(msg, 'error');
    } finally {
      setValidating(false);
    }
  };

  const handleSaveGraphDraft = async () => {
    if (saving || publishing) return;
    setSaving(true);
    setValidationBanner(null);
    try {
      const updated = await saveWorkflowDraftApi(workflow._id, buildGraphRequestPayload());
      setHasUnsavedChanges(false);
      setLastSavedAt(new Date().toISOString());
      setDiagnosticErrors([]);
      showToast('Visual workflow draft saved', 'success');
      if (onUpdated) await onUpdated(updated);
    } catch (err) {
      const msg = extractErrorMessage(err, 'Failed to save draft');
      setDiagnosticErrors(
        liveValidation.errors.length > 0
          ? liveValidation.errors
          : [{ id: 'save_err', nodeId: null, message: msg }]
      );
      setValidationBanner({ ok: false, text: msg });
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const performPublishGraph = async () => {
    if (saving || publishing) return;
    setPublishing(true);
    setValidationBanner(null);
    try {
      const updated = await publishWorkflowApi(workflow._id, buildGraphRequestPayload());
      setHasUnsavedChanges(false);
      setLastSavedAt(new Date().toISOString());
      setDiagnosticErrors([]);
      setConfirmSwitchToGraph(false);
      showToast(`Published visual workflow v${updated.version}`, 'success');
      if (onUpdated) await onUpdated(updated);
    } catch (err) {
      const msg = extractErrorMessage(err, 'Graph validation failed — cannot publish');
      setDiagnosticErrors(
        liveValidation.errors.length > 0
          ? liveValidation.errors
          : [{ id: 'pub_err', nodeId: null, message: msg }]
      );
      setValidationBanner({ ok: false, text: msg });
      showToast(msg, 'error');
    } finally {
      setPublishing(false);
    }
  };

  const handlePublishGraph = async () => {
    if (!liveValidation.valid) {
      setDiagnosticErrors(liveValidation.errors);
      setValidationBanner({
        ok: false,
        text: liveValidation.errors[0]?.message || 'Resolve graph validation errors before publishing.'
      });
      return;
    }
    if (workflow?.executionMode !== 'graph') {
      setConfirmSwitchToGraph(true);
      return;
    }
    await performPublishGraph();
  };

  const handleBackNavigation = (target) => {
    if (hasUnsavedChanges) {
      setPendingNavTarget(target);
      return;
    }
    if (onNavigateBack) onNavigateBack(target);
  };

  // Drag resizer for Right Inspector / Left Library
  const startResize = (side, startX) => {
    const startW = side === 'left' ? leftWidth : rightWidth;
    const onMove = (ev) => {
      const delta = ev.clientX - startX;
      if (side === 'left') {
        setLeftWidth(Math.min(310, Math.max(210, startW + delta)));
      } else {
        setRightWidth(Math.min(480, Math.max(280, startW - delta)));
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Filtered Node Library
  const filteredGroups = useMemo(() => {
    const q = nodeSearch.trim().toLowerCase();
    return NODE_LIBRARY_GROUPS.map((grp) => ({
      ...grp,
      items: grp.items.filter(
        (item) =>
          !q ||
          item.label.toLowerCase().includes(q) ||
          item.desc.toLowerCase().includes(q) ||
          grp.label.toLowerCase().includes(q)
      )
    })).filter((grp) => grp.items.length > 0);
  }, [nodeSearch]);

  const selectedNodeErrors = selectedNode ? liveValidation.errorsByNodeId.get(selectedNode.id) || [] : [];

  const rootContainerClass = fullScreenLayout
    ? 'h-[100dvh] w-full flex flex-col overflow-hidden bg-slate-100'
    : 'flex flex-col rounded-xl border border-slate-200 bg-slate-100 overflow-hidden shadow-sm';

  const workspaceHeightClass = fullScreenLayout ? 'flex-1 min-h-0' : 'h-[600px] min-h-[540px]';

  const renderNodeLibraryBody = () => (
    <div className="flex flex-col h-full min-h-0 bg-white">
      <div className="p-3 border-b border-slate-200 space-y-2 shrink-0">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Node Library
          </h3>
          <button
            type="button"
            onClick={() => setLeftOpen(false)}
            title="Collapse Node Library"
            aria-label="Collapse Node Library"
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        </div>
        <div className="relative">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
          <input
            type="search"
            value={nodeSearch}
            onChange={(e) => setNodeSearch(e.target.value)}
            placeholder="Search nodes..."
            aria-label="Search nodes"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2.5 py-1.5 text-xs focus:bg-white focus:border-indigo-500 focus:outline-none"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {filteredGroups.map((grp) => {
          const GrpIcon = GROUP_ICON[grp.id] || Zap;
          const colorCls = GROUP_COLOR[grp.id] || GROUP_COLOR.actions;
          return (
            <div key={grp.id} className="space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
                {grp.label}
              </p>
              <div className="space-y-1.5">
                {grp.items.map((item) => (
                  <button
                    key={item.presetId}
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(
                        'application/flowops-node-preset',
                        JSON.stringify({ presetId: item.presetId, type: item.type })
                      );
                      e.dataTransfer.setData('application/flowops-node', item.type);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onClick={() => addPresetNode(item)}
                    className={`w-full flex items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition cursor-grab active:cursor-grabbing ${colorCls}`}
                  >
                    <GrpIcon className="h-4 w-4 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold leading-tight">{item.label}</p>
                      <p className="text-[11px] opacity-80 leading-snug mt-0.5">{item.desc}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderInspectorBody = () => (
    <div className="flex flex-col h-full min-h-0 bg-white">
      <div className="flex items-center justify-between p-3 border-b border-slate-200 shrink-0">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">Node Inspector</h3>
        <button
          type="button"
          onClick={() => setRightOpen(false)}
          title="Collapse Node Inspector"
          aria-label="Collapse Node Inspector"
          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <PanelRightClose className="h-4 w-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-3.5">
        <WorkflowNodeInspector
          selectedNode={selectedNode}
          wfType={wfType}
          workflowConfig={basePayload?.config || workflow?.config || {}}
          activeMembers={activeMembers}
          nodeErrors={selectedNodeErrors}
          onUpdateNode={updateSelectedNode}
          onDuplicateNode={duplicateSelectedNode}
          onDeleteNode={deleteSelectedNode}
          onClearSelection={() => setSelectedNodeId(null)}
        />
      </div>
    </div>
  );

  return (
    <div ref={designerRootRef} className={rootContainerClass} data-testid="workflow-designer-root">
      {/* Top Sticky Editor Header + Action Toolbar */}
      <header className="sticky top-0 z-20 shrink-0 border-b border-slate-200 bg-white px-3 sm:px-4 py-2.5 shadow-sm space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {fullScreenLayout && (
              <button
                type="button"
                onClick={() => handleBackNavigation(backTarget)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Workflows
              </button>
            )}
            {fullScreenLayout && detailsTarget && (
              <button
                type="button"
                onClick={() => handleBackNavigation(detailsTarget)}
                className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                <Settings2 className="h-3.5 w-3.5" /> Policy
              </button>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-sm font-bold text-slate-900 truncate">{workflow.name}</h1>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  {formatLabel(wfType)}
                </span>
                <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                  v{workflow.version}
                </span>
                <StatusBadge status={workflow.draft?.hasDraft ? 'pending' : 'active'} />
                <span
                  className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                    workflow.executionMode === 'graph'
                      ? 'bg-violet-100 text-violet-800'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  Mode: {workflow.executionMode === 'graph' ? 'Visual Graph' : 'Linear Stages'}
                </span>
                {hasUnsavedChanges ? (
                  <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                    Unsaved changes
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-400">
                    {lastSavedAt ? `Saved ${formatDateTime(lastSavedAt)}` : 'Saved'}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {!leftOpen && (
              <button
                type="button"
                onClick={() => setLeftOpen(true)}
                aria-label="Open Node Library"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <PanelLeftOpen className="h-3.5 w-3.5" /> Library
              </button>
            )}
            {!rightOpen && (
              <button
                type="button"
                onClick={() => setRightOpen(true)}
                aria-label="Open Node Inspector"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <PanelRightOpen className="h-3.5 w-3.5" /> Inspector
              </button>
            )}

            <button
              type="button"
              disabled={history.past.length === 0}
              onClick={handleUndo}
              title="Undo"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" /> <span className="hidden xl:inline">Undo</span>
            </button>
            <button
              type="button"
              disabled={history.future.length === 0}
              onClick={handleRedo}
              title="Redo"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <Redo2 className="h-3.5 w-3.5" /> <span className="hidden xl:inline">Redo</span>
            </button>
            <button
              type="button"
              onClick={handleAutoArrange}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <LayoutGrid className="h-3.5 w-3.5" /> Auto Arrange
            </button>
            <button
              type="button"
              onClick={handleFitView}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Scan className="h-3.5 w-3.5" /> Fit View
            </button>
            <button
              type="button"
              onClick={() => reactFlow.zoomIn?.()}
              aria-label="Zoom In"
              title="Zoom In"
              className="hidden sm:inline-flex items-center rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-50"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => reactFlow.zoomOut?.()}
              aria-label="Zoom Out"
              title="Zoom Out"
              className="hidden sm:inline-flex items-center rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-50"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleResetToDefault}
              title="Generate clean graph from Linear Stages"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Generate from Linear Stages</span>
            </button>

            {fullScreenLayout ? (
              <button
                type="button"
                onClick={handleToggleFullscreen}
                title="Toggle Full Screen"
                aria-label="Toggle Full Screen"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {isBrowserFullscreen ? (
                  <Minimize2 className="h-3.5 w-3.5" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" />
                )}
              </button>
            ) : (
              <Link
                to={`/workflows/${workflow._id}/builder`}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Maximize2 className="h-3.5 w-3.5" /> Full Screen
              </Link>
            )}

            <button
              type="button"
              disabled={validating}
              onClick={handleValidateGraph}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              {validating ? 'Validating...' : 'Validate Graph'}
            </button>
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Eye className="h-3.5 w-3.5" /> Preview
            </button>
            <button
              type="button"
              disabled={saving || publishing}
              onClick={handleSaveGraphDraft}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : 'Save Graph Draft'}
            </button>
            <button
              type="button"
              disabled={saving || publishing}
              onClick={handlePublishGraph}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              {publishing
                ? 'Publishing...'
                : workflow?.executionMode !== 'graph'
                ? 'Switch to Graph & Publish'
                : 'Publish Graph'}
            </button>
          </div>
        </div>

        {validationBanner && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs font-medium flex items-center justify-between gap-2 ${
              validationBanner.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            <span>{validationBanner.text}</span>
            <button
              type="button"
              onClick={() => setValidationBanner(null)}
              className="text-current opacity-60 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </header>

      {/* Main Three-Panel Workspace */}
      <div className={`relative flex min-w-0 overflow-hidden ${workspaceHeightClass}`}>
        {/* LEFT PANEL — Desktop/Laptop fixed column */}
        {!isCompact && leftOpen && (
          <aside
            data-testid="node-library-panel"
            style={{ width: leftWidth, minWidth: 210, maxWidth: 310 }}
            className="shrink-0 border-r border-slate-200 bg-white flex flex-col min-h-0"
          >
            {renderNodeLibraryBody()}
          </aside>
        )}

        {/* LEFT RESIZE HANDLE */}
        {!isCompact && leftOpen && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize Node Library"
            onMouseDown={(e) => startResize('left', e.clientX)}
            className="w-1.5 shrink-0 cursor-col-resize bg-slate-200/70 hover:bg-indigo-400 transition-colors flex items-center justify-center"
          >
            <GripVertical className="h-3 w-3 text-slate-400" />
          </div>
        )}

        {/* CENTRE PANEL — Flexible Workflow Canvas */}
        <main
          ref={wrapperRef}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
          }}
          onDrop={handleDrop}
          data-testid="workflow-canvas-container"
          className="relative flex-1 min-w-0 min-h-0 h-full bg-slate-50 overflow-hidden"
        >
          <NodeDisplayContext.Provider value={nodeDisplayContextValue}>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={WORKFLOW_NODE_TYPES}
              onNodesChange={handleNodesChange}
              onEdgesChange={handleEdgesChange}
              onNodeDragStop={() => setHasUnsavedChanges(true)}
              onConnect={onConnect}
              onNodeClick={(_evt, node) => {
                setSelectedNodeId(node.id);
                setRightOpen(true);
              }}
              onPaneClick={() => setSelectedNodeId(null)}
              fitView
              deleteKeyCode={['Backspace', 'Delete']}
            >
              <Background gap={18} size={1} />
              <Controls />
              {!isCompact && <MiniMap zoomable pannable />}
            </ReactFlow>
          </NodeDisplayContext.Provider>

          {/* Validation Diagnostics Drawer / Overlay */}
          {diagnosticErrors.length > 0 && (
            <div
              data-testid="graph-diagnostics"
              className="absolute bottom-3 left-3 right-3 sm:right-auto sm:max-w-md z-10 rounded-xl border border-rose-300 bg-white/95 backdrop-blur p-3 shadow-lg space-y-2 max-h-48 overflow-y-auto"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-rose-800 flex items-center gap-1.5">
                  <AlertCircle className="h-4 w-4" />
                  Graph Validation Issues ({diagnosticErrors.length})
                </p>
                <div className="flex items-center gap-2">
                  {!nodes.some((n) => n.type === 'trigger') && (
                    <button
                      type="button"
                      onClick={() => addPresetNode(`trigger_${wfType}`, { x: 80, y: 150 })}
                      className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-indigo-700"
                    >
                      <Plus className="h-3 w-3" /> Add Trigger
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDiagnosticErrors([])}
                    className="text-slate-400 hover:text-slate-700"
                    aria-label="Dismiss diagnostics"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <ul className="space-y-1">
                {diagnosticErrors.map((err) => (
                  <li key={err.id}>
                    {err.nodeId ? (
                      <button
                        type="button"
                        onClick={() => focusDiagnosticNode(err.nodeId)}
                        className="w-full text-left rounded px-2 py-1 text-[11px] text-rose-800 bg-rose-50 hover:bg-rose-100 transition"
                      >
                        {err.message}
                      </button>
                    ) : (
                      <p className="px-2 py-1 text-[11px] text-rose-800 bg-rose-50 rounded">
                        {err.message}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </main>

        {/* RIGHT RESIZE HANDLE */}
        {!isCompact && rightOpen && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize Node Inspector"
            data-testid="inspector-resizer"
            onMouseDown={(e) => startResize('right', e.clientX)}
            className="w-1.5 shrink-0 cursor-col-resize bg-slate-200/70 hover:bg-indigo-400 transition-colors flex items-center justify-center"
          >
            <GripVertical className="h-3 w-3 text-slate-400" />
          </div>
        )}

        {/* RIGHT PANEL — Desktop/Laptop fixed column */}
        {!isCompact && rightOpen && (
          <aside
            data-testid="node-inspector-panel"
            style={{ width: rightWidth, minWidth: 280, maxWidth: 480 }}
            className="shrink-0 border-l border-slate-200 bg-white flex flex-col min-h-0"
          >
            {renderInspectorBody()}
          </aside>
        )}

        {/* TABLET / MOBILE DRAWER OVERLAYS */}
        {isCompact && leftOpen && (
          <div className="fixed inset-0 z-40 flex">
            <div
              className="fixed inset-0 bg-slate-900/40"
              onClick={() => setLeftOpen(false)}
            />
            <aside
              data-testid="node-library-drawer"
              className="relative z-10 w-72 max-w-[85vw] h-full bg-white shadow-xl border-r border-slate-200"
            >
              {renderNodeLibraryBody()}
            </aside>
          </div>
        )}

        {isCompact && rightOpen && (
          <div className="fixed inset-0 z-40 flex justify-end">
            <div
              className="fixed inset-0 bg-slate-900/40"
              onClick={() => setRightOpen(false)}
            />
            <aside
              data-testid="node-inspector-drawer"
              className="relative z-10 w-80 max-w-[90vw] h-full bg-white shadow-xl border-l border-slate-200"
            >
              {renderInspectorBody()}
            </aside>
          </div>
        )}
      </div>

      {/* Preview Graph Modal */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Visual Workflow Preview · {workflow.name}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
            <div
              className={`rounded-lg border px-3.5 py-2 text-xs ${
                liveValidation.valid
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {liveValidation.valid
                ? `Valid graph: ${nodes.length} node(s) and ${edges.length} connection(s) ready to execute.`
                : `${liveValidation.errors.length} validation issue(s) must be resolved before publishing.`}
            </div>
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Configured Nodes ({nodes.length})
              </p>
              <ul className="space-y-1.5 text-xs">
                {nodes.map((n) => (
                  <li key={n.id} className="rounded-lg border border-slate-200 p-2.5 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">{n.data?.label || n.type}</p>
                      <p className="text-slate-500">
                        {formatLabel(n.type)}
                        {n.type === 'condition' && n.data?.config?.field
                          ? ` · ${n.data.config.field} ${n.data.config.operator} ${n.data.config.value}`
                          : ''}
                        {n.type === 'approval' && n.data?.config?.approver?.type
                          ? ` · ${formatLabel(n.data.config.approver.type)} (${n.data.config.deadlineHours || 48}h)`
                          : ''}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmSwitchToGraph}
        title="Switch Active Mode to Visual Graph?"
        message="This workflow currently executes in Linear Stages mode. Publishing this visual graph will make the graph authoritative for new requests while leaving your linear stages intact and preserving in-progress executions on their original snapshot."
        confirmLabel="Switch to Graph & Publish"
        loading={publishing}
        onConfirm={performPublishGraph}
        onCancel={() => setConfirmSwitchToGraph(false)}
      />

      <ConfirmDialog
        open={Boolean(pendingNavTarget)}
        title="Leave Designer with Unsaved Changes?"
        message="You have unsaved changes in your workflow graph. Leaving now will discard unsaved edits."
        confirmLabel="Leave Without Saving"
        tone="danger"
        onConfirm={() => {
          const target = pendingNavTarget;
          setPendingNavTarget(null);
          setHasUnsavedChanges(false);
          if (onNavigateBack && target) onNavigateBack(target);
        }}
        onCancel={() => setPendingNavTarget(null)}
      />
    </div>
  );
}

export default function VisualWorkflowEditor(props) {
  return (
    <ReactFlowProvider>
      <EditorInner {...props} />
    </ReactFlowProvider>
  );
}
