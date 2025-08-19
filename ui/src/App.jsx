import React, { useEffect, useState, useCallback } from 'react';
import { ReactFlow, Background, Controls, MiniMap, useNodesState, useEdgesState, BackgroundVariant } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './index.css';

// 📌 Layout builder
function layoutTrace(trace) {
  const childrenMap = {};
  const parentCount = {};
  for (const step of trace.steps) {
    childrenMap[step.id] = step.next;
    if (!parentCount[step.id]) parentCount[step.id] = 0;
    for (const child of step.next) {
      parentCount[child] = (parentCount[child] || 0) + 1;
    }
  }

  const roots = Object.keys(childrenMap).filter(id => parentCount[id] === 0);

  const yGap = 80;
  const xGap = 80;
  let nextX = 0;
  const positions = {};

  function layout(id, depth) {
    const children = childrenMap[id] || [];
    let x = nextX;
    if (children.length === 0) {
      positions[id] = { x, y: depth * yGap };
      nextX += xGap;
      return positions[id].x;
    } else {
      const childXs = children.map(child => layout(child, depth + 1));
      const minX = Math.min(...childXs);
      const maxX = Math.max(...childXs);
      const centerX = (minX + maxX) / 2;
      positions[id] = { x: centerX, y: depth * yGap };
      return centerX;
    }
  }

  roots.forEach(root => layout(root, 0));

  const nodes = trace.steps.map(step => ({
    id: step.id,
    data: { label: step.id },
    position: positions[step.id] || { x: 0, y: 0 },
    sourcePosition: 'bottom',
    targetPosition: 'top',
    type: 'default'
  }));

  const nodeMap = Object.fromEntries(nodes.map(n => [n.id, true]));
  const edges = [];
  for (const step of trace.steps) {
    for (const next of step.next) {
      if (nodeMap[step.id] && nodeMap[next]) {
        edges.push({
          id: `${step.id}->${next}`,
          source: step.id,
          target: next,
          animated: false
        });
      }
    }
  }

  return { nodes, edges };
}

export default function App() {
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      const v = localStorage.getItem('flow_sidebar_open');
      return v === null ? true : v === 'true';
    } catch (e) {
      return true;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('flow_sidebar_open', sidebarOpen ? 'true' : 'false');
    } catch (e) {
      // ignore
    }
  }, [sidebarOpen]);

  const loadTrace = useCallback(async () => {
    try {
      const res = await fetch('/api/trace');
      const trace = await res.json();
      const { nodes, edges } = layoutTrace(trace);
      setNodes(nodes);
      setEdges(edges);
    } catch (err) {
      console.error('[flow] Failed to fetch trace:', err);
    }
  }, [setNodes, setEdges]);

  useEffect(() => {
    loadTrace();

    // 📡 Socket.IO via CDN (global `io`)
    const socket = window.io('http://localhost:5173', {
      path: '/__flow/socket.io'
    });

    socket.on('connect', () => {
      console.log('[flow] Socket.IO connected');
    });

    socket.on('flow:traceUpdate', data => {
      console.log('[flow] Trace update received');
      try {
        const { nodes, edges } = layoutTrace(data);
        setNodes(nodes);
        setEdges(edges);
      } catch (err) {
        console.error('[flow] Error applying trace update:', err);
      }
    });

    socket.on('disconnect', () => {
      console.warn('[flow] Socket.IO disconnected');
    });

    socket.on('connect_error', err => {
      console.error('[flow] Socket.IO connection error:', err);
    });

    return () => {
      socket.disconnect();
    };
  }, [loadTrace, setNodes, setEdges]);

  return (
    <div className='w-screen h-screen bg-gray-900 text-gray-100 overflow-hidden relative'>
      {/* Navbar */}
      <div className='fixed top-0 left-0 w-full h-12 bg-gray-800 text-gray-100 flex items-center px-4 font-semibold text-lg shadow z-10'>
        <div className='flex items-center gap-3'>
          <button aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'} onClick={() => setSidebarOpen(open => !open)} className='p-2 rounded hover:bg-gray-700 focus:outline-none'>
            <svg xmlns='http://www.w3.org/2000/svg' className='h-5 w-5' viewBox='0 0 20 20' fill='currentColor'>
              {sidebarOpen ? <path fillRule='evenodd' d='M4 5h12v2H4V5zm0 4h12v2H4V9zm0 4h12v2H4v-2z' clipRule='evenodd' /> : <path fillRule='evenodd' d='M3 5h14v2H3V5zm0 4h10v2H3V9zm0 4h6v2H3v-2z' clipRule='evenodd' />}
            </svg>
          </button>
          <div className='px-2'>Overflow</div>
        </div>
      </div>

      {/* Sidebar */}
      {sidebarOpen && (
        <div className='absolute top-12 left-0 w-48 h-[calc(100vh-3rem)] bg-gray-800 border-r border-gray-700 box-border p-3 z-5'>
          <div className='flex flex-col gap-2'>
            <div className='flex flex-col bg-gray-700 p-2 rounded'>
              <h1 className='font-semibold text-xl text-center mb-4'>Debug</h1>
              <div className='flex flex-col gap-2 text-sm'>
                <button className='bg-blue-600 hover:bg-blue-700 text-white py-1 px-3 rounded'>RT Dataflow</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Canvas */}
      <div className={`absolute top-12 ${sidebarOpen ? 'left-48 w-[calc(100vw-12rem)]' : 'left-0 w-full'} h-[calc(100vh-3rem)] bg-gray-900`}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          fitView
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          nodesDraggable={true}
          nodesConnectable={true}
          panOnScroll
          zoomOnScroll
          defaultEdgeOptions={{
            style: { stroke: '#727272ff', strokeWidth: 1 },
            type: 'bezier',
            animated: false
          }}>
          <MiniMap nodeColor={n => (n.type === 'default' ? '#34bd5dff' : '#ff0000')} />
          <Controls />
          <Background />
        </ReactFlow>
      </div>
    </div>
  );
}
