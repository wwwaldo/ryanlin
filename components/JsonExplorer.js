"use client";
import { useState, useMemo, useCallback, useRef, useEffect } from "react";

const SAMPLE_JSON = {
  name: "JSON Explorer",
  version: "1.0.0",
  description: "A visual tool for exploring JSON data",
  features: ["tree view", "search", "path copying", "url detection", "type badges"],
  author: {
    name: "Ryan",
    links: {
      github: "https://github.com/example",
      website: "https://example.com"
    }
  },
  config: {
    maxDepth: null,
    theme: "dark",
    expandAll: false,
    showTypes: true
  },
  users: [
    { id: 1, name: "Alice", active: true, score: 98.5, tags: ["admin", "editor"] },
    { id: 2, name: "Bob", active: false, score: 72.1, tags: ["viewer"] },
    { id: 3, name: "Charlie", active: true, score: 88.0, tags: ["editor", "reviewer"] }
  ],
  metadata: {
    created: "2026-02-08T10:00:00Z",
    api: "https://api.example.com/v2/data",
    stats: { total: 3, active: 2, avgScore: 86.2 }
  }
};

const TYPE_COLORS = {
  string: { bg: "bg-emerald-900/40", text: "text-emerald-400", badge: "bg-emerald-800 text-emerald-300" },
  number: { bg: "bg-blue-900/40", text: "text-blue-400", badge: "bg-blue-800 text-blue-300" },
  boolean: { bg: "bg-amber-900/40", text: "text-amber-400", badge: "bg-amber-800 text-amber-300" },
  null: { bg: "bg-gray-700/40", text: "text-gray-400", badge: "bg-gray-700 text-gray-400" },
  object: { bg: "bg-purple-900/40", text: "text-purple-400", badge: "bg-purple-800 text-purple-300" },
  array: { bg: "bg-cyan-900/40", text: "text-cyan-400", badge: "bg-cyan-800 text-cyan-300" },
};

function getType(val) {
  if (val === null) return "null";
  if (Array.isArray(val)) return "array";
  return typeof val;
}

function isUrl(str) {
  try {
    const u = new URL(str);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch { return false; }
}

function matchesSearch(key, value, search) {
  if (!search) return true;
  const s = search.toLowerCase();
  if (String(key).toLowerCase().includes(s)) return true;
  if (value === null) return "null".includes(s);
  if (typeof value !== "object") return String(value).toLowerCase().includes(s);
  return JSON.stringify(value).toLowerCase().includes(s);
}

function countItems(val) {
  if (Array.isArray(val)) return val.length;
  if (val && typeof val === "object") return Object.keys(val).length;
  return 0;
}

// Convert internal path array ["root", "users", 0, "name"] → jq path ".users[0].name"
function toJqPath(pathParts) {
  if (!pathParts || pathParts.length === 0) return ".";
  let result = "";
  for (let i = 0; i < pathParts.length; i++) {
    const part = pathParts[i];
    if (part === "root") {
      result = ".";
      continue;
    }
    if (typeof part === "number" || /^\d+$/.test(part)) {
      result += `[${part}]`;
    } else if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(part)) {
      result += (result === "." ? "" : ".") + part;
      if (result.charAt(0) !== ".") result = "." + result;
    } else {
      result += `["${part}"]`;
    }
  }
  return result || ".";
}

// Resolve a value from an object given a path array
function getValueAtPathArray(obj, pathParts) {
  let current = obj;
  for (const part of pathParts) {
    if (part === "root") continue;
    if (current === null || current === undefined) return undefined;
    const idx = /^\d+$/.test(String(part)) ? parseInt(part) : part;
    current = Array.isArray(current) ? current[idx] : current[part];
  }
  return current;
}

function collectPaths(obj, prefix = "") {
  const paths = new Set();
  if (obj && typeof obj === "object") {
    paths.add(prefix || "root");
    const entries = Array.isArray(obj) ? obj.map((v, i) => [String(i), v]) : Object.entries(obj);
    for (const [k, v] of entries) {
      const p = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === "object") {
        for (const sub of collectPaths(v, p)) paths.add(sub);
      }
    }
  }
  return paths;
}

function CopyButton({ text, label, alwaysVisible }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button
      onClick={(e) => { e.stopPropagation(); copy(); }}
      className={`${alwaysVisible ? "opacity-100" : "opacity-0 group-hover:opacity-100"} transition-opacity ml-2 px-1.5 py-0.5 rounded text-xs bg-gray-700 hover:bg-gray-600 text-gray-300`}
      title={label || "Copy"}
    >
      {copied ? "✓ Copied" : "⎘"}
    </button>
  );
}

function ValueDisplay({ value }) {
  const type = getType(value);
  const colors = TYPE_COLORS[type];

  if (type === "null") return <span className={colors.text}>null</span>;
  if (type === "boolean") return <span className={colors.text}>{value ? "true" : "false"}</span>;
  if (type === "number") return <span className={colors.text}>{value}</span>;
  if (type === "string") {
    if (isUrl(value)) {
      return (
        <a href={value} target="_blank" rel="noopener noreferrer"
          className="text-emerald-400 underline decoration-emerald-600 hover:text-emerald-300 hover:decoration-emerald-400 transition-colors"
          onClick={e => e.stopPropagation()}>
          "{value}"
        </a>
      );
    }
    const display = value.length > 120 ? value.slice(0, 120) + "…" : value;
    return <span className={colors.text}>"{display}"</span>;
  }
  return null;
}

function TypeBadge({ type, count }) {
  const colors = TYPE_COLORS[type];
  return (
    <span className={`${colors.badge} px-1.5 py-0.5 rounded text-xs font-mono ml-2`}>
      {type === "array" ? `[${count}]` : type === "object" ? `{${count}}` : type}
    </span>
  );
}

function TreeNode({ keyName, value, path, depth, search, expandedPaths, toggleExpand, onSelect, selectedPath }) {
  const type = getType(value);
  const isComplex = type === "object" || type === "array";
  const pathStr = path.join(".");
  const isExpanded = expandedPaths.has(pathStr);
  const isSelected = selectedPath === pathStr;
  const count = isComplex ? countItems(value) : 0;

  if (!matchesSearch(keyName, value, search) && search) return null;

  const entries = isComplex
    ? (type === "array" ? value.map((v, i) => [i, v]) : Object.entries(value))
    : [];

  const filteredEntries = search
    ? entries.filter(([k, v]) => matchesSearch(k, v, search))
    : entries;

  return (
    <div className="select-none">
      <div
        className={`group flex items-center py-1 px-2 rounded cursor-pointer transition-all duration-150 hover:bg-gray-800/80 ${
          isSelected ? "bg-gray-800 ring-1 ring-cyan-700/50" : ""
        }`}
        style={{ paddingLeft: `${depth * 20 + 8}px` }}
        onClick={() => {
          if (isComplex) toggleExpand(pathStr);
          onSelect(path);
        }}
      >
        {isComplex ? (
          <span className={`mr-1.5 text-gray-500 transition-transform duration-200 inline-block text-xs ${isExpanded ? "rotate-90" : ""}`}>
            ▶
          </span>
        ) : (
          <span className="mr-1.5 w-3 inline-block" />
        )}

        {keyName !== null && (
          <span className="text-gray-300 font-medium mr-1.5">
            {typeof keyName === "number" ? (
              <span className="text-gray-500 font-mono text-sm">{keyName}</span>
            ) : (
              <span>"{keyName}"</span>
            )}
            <span className="text-gray-600 mx-1">:</span>
          </span>
        )}

        {isComplex ? (
          <>
            <TypeBadge type={type} count={count} />
            {!isExpanded && count > 0 && (
              <span className="text-gray-600 text-sm ml-2 italic">
                {type === "array" ? `[…]` : `{…}`}
              </span>
            )}
          </>
        ) : (
          <>
            <ValueDisplay value={value} />
            <TypeBadge type={type} count={count} />
          </>
        )}

        <CopyButton text={isComplex ? JSON.stringify(value, null, 2) : String(value)} label="Copy value" />
      </div>

      {isComplex && isExpanded && (
        <div className={depth > 0 ? "border-l border-gray-800 ml-4" : ""} style={{ marginLeft: `${depth * 20 + 16}px` }}>
          {filteredEntries.map(([k, v]) => (
            <TreeNode
              key={`${pathStr}.${k}`}
              keyName={k}
              value={v}
              path={[...path, k]}
              depth={depth + 1}
              search={search}
              expandedPaths={expandedPaths}
              toggleExpand={toggleExpand}
              onSelect={onSelect}
              selectedPath={selectedPath}
            />
          ))}
          {filteredEntries.length === 0 && search && (
            <div className="text-gray-600 text-sm py-1 italic" style={{ paddingLeft: "28px" }}>
              No matches
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Query bar component — the star of the show
function QueryBar({ jqPath, queryHistory, onHistorySelect, onClear }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(jqPath);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="bg-gray-900 border-b border-gray-800 px-4 py-2">
      {/* Main query display */}
      <div className="flex items-center gap-2">
        <span className="text-cyan-500 font-mono text-sm font-bold flex-shrink-0">jq</span>
        <div className="flex-1 flex items-center bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 font-mono text-sm overflow-x-auto">
          {jqPath ? (
            <span className="text-cyan-300 whitespace-nowrap">{jqPath}</span>
          ) : (
            <span className="text-gray-600 italic">Click a node to generate its jq path…</span>
          )}
        </div>
        {jqPath && (
          <>
            <button
              onClick={handleCopy}
              className={`flex-shrink-0 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                copied
                  ? "bg-emerald-700 text-emerald-100"
                  : "bg-cyan-700 hover:bg-cyan-600 text-white"
              }`}
            >
              {copied ? "✓ Copied!" : "Copy"}
            </button>
            <button
              onClick={onClear}
              className="flex-shrink-0 px-2 py-2 rounded-lg text-sm text-gray-500 hover:text-gray-300 hover:bg-gray-800 transition-colors"
              title="Clear"
            >
              ×
            </button>
          </>
        )}
      </div>

      {/* Query history chips */}
      {queryHistory.length > 0 && (
        <div className="flex items-center gap-1.5 mt-2 overflow-x-auto pb-0.5">
          <span className="text-gray-600 text-xs flex-shrink-0">Recent:</span>
          {queryHistory.map((q, i) => (
            <button
              key={`${q}-${i}`}
              onClick={() => onHistorySelect(q)}
              className={`flex-shrink-0 px-2 py-0.5 rounded text-xs font-mono transition-colors ${
                q === jqPath
                  ? "bg-cyan-900/50 text-cyan-300 ring-1 ring-cyan-700"
                  : "bg-gray-800 text-gray-400 hover:bg-gray-700 hover:text-gray-300"
              }`}
            >
              {q}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Detail panel with jq path shown prominently
function DetailPanel({ jqPath, value, onClose }) {
  if (value === undefined) return null;
  const type = getType(value);
  const colors = TYPE_COLORS[type];
  const isComplex = type === "object" || type === "array";

  return (
    <div className="bg-gray-900 border-l border-gray-700 p-4 overflow-auto h-full">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-gray-400 text-sm font-medium uppercase tracking-wide">Inspector</h3>
        <button onClick={onClose} className="text-gray-500 hover:text-gray-300 text-lg">×</button>
      </div>

      <div className="mb-4">
        <div className="text-gray-500 text-xs mb-1">jq Path</div>
        <div className="group font-mono text-sm bg-gray-800 rounded p-2 break-all text-cyan-300 flex items-center">
          <span className="flex-1">{jqPath}</span>
          <CopyButton text={jqPath} label="Copy path" alwaysVisible />
        </div>
      </div>

      <div className="mb-4">
        <div className="text-gray-500 text-xs mb-1">Type</div>
        <span className={`${colors.badge} px-2 py-1 rounded text-sm font-mono`}>{type}</span>
        {isComplex && (
          <span className="text-gray-500 text-sm ml-2">
            ({countItems(value)} {type === "array" ? "items" : "keys"})
          </span>
        )}
      </div>

      {isComplex && (
        <div className="mb-4">
          <div className="text-gray-500 text-xs mb-1">Keys</div>
          <div className="flex flex-wrap gap-1">
            {(Array.isArray(value) ? value.map((_, i) => String(i)) : Object.keys(value)).slice(0, 20).map(k => (
              <span key={k} className="px-1.5 py-0.5 bg-gray-800 rounded text-xs text-gray-400 font-mono">{k}</span>
            ))}
            {countItems(value) > 20 && (
              <span className="px-1.5 py-0.5 text-xs text-gray-600">+{countItems(value) - 20} more</span>
            )}
          </div>
        </div>
      )}

      <div>
        <div className="text-gray-500 text-xs mb-1">Value</div>
        <pre className={`${colors.bg} rounded p-3 text-sm font-mono overflow-auto max-h-96 whitespace-pre-wrap break-all ${colors.text}`}>
          {isComplex ? JSON.stringify(value, null, 2) : String(value)}
        </pre>
      </div>

      {type === "string" && isUrl(value) && (
        <div className="mt-4">
          <a href={value} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-900/30 hover:bg-emerald-900/50 text-emerald-400 rounded text-sm transition-colors">
            Open URL ↗
          </a>
        </div>
      )}

      {/* Usage hint */}
      <div className="mt-4 p-3 bg-gray-800/50 rounded-lg border border-gray-800">
        <div className="text-gray-500 text-xs mb-1.5">Usage</div>
        <code className="text-xs text-gray-400 font-mono">
          echo '$json' | jq '{jqPath}'
        </code>
      </div>
    </div>
  );
}

export default function JsonExplorer() {
  const [jsonInput, setJsonInput] = useState("");
  const [parsedJson, setParsedJson] = useState(SAMPLE_JSON);
  const [parseError, setParseError] = useState("");
  const [showInput, setShowInput] = useState(false);
  const [search, setSearch] = useState("");
  const [expandedPaths, setExpandedPaths] = useState(new Set(["root"]));
  const [selectedPathArray, setSelectedPathArray] = useState(null);
  const [selectedPathStr, setSelectedPathStr] = useState(null);
  const [showDetail, setShowDetail] = useState(false);
  const [queryHistory, setQueryHistory] = useState([]);
  const inputRef = useRef(null);

  const jqPath = selectedPathArray ? toJqPath(selectedPathArray) : "";

  const toggleExpand = useCallback((path) => {
    setExpandedPaths(prev => {
      const next = new Set(prev);
      next.has(path) ? next.delete(path) : next.add(path);
      return next;
    });
  }, []);

  const expandAll = useCallback(() => {
    if (parsedJson) setExpandedPaths(collectPaths(parsedJson));
  }, [parsedJson]);

  const collapseAll = useCallback(() => {
    setExpandedPaths(new Set(["root"]));
  }, []);

  const handleParse = useCallback(() => {
    try {
      const trimmed = jsonInput.trim();
      if (!trimmed) { setParseError("Paste some JSON to explore"); return; }
      const parsed = JSON.parse(trimmed);
      setParsedJson(parsed);
      setParseError("");
      setShowInput(false);
      setExpandedPaths(new Set(["root"]));
      setSelectedPathArray(null);
      setSelectedPathStr(null);
      setSearch("");
      setQueryHistory([]);
    } catch (e) {
      setParseError(`Parse error: ${e.message}`);
    }
  }, [jsonInput]);

  const handleSelect = useCallback((pathArray) => {
    const pathStr = pathArray.join(".");
    setSelectedPathArray(pathArray);
    setSelectedPathStr(pathStr);
    setShowDetail(true);

    const newJq = toJqPath(pathArray);
    setQueryHistory(prev => {
      const without = prev.filter(p => p !== newJq);
      return [newJq, ...without].slice(0, 10);
    });
  }, []);

  const handleHistorySelect = useCallback((jqPathStr) => {
    // When clicking a history item, just copy it
    navigator.clipboard.writeText(jqPathStr);
  }, []);

  const selectedValue = selectedPathArray
    ? getValueAtPathArray(parsedJson, selectedPathArray)
    : undefined;

  const stats = useMemo(() => {
    const str = JSON.stringify(parsedJson);
    return { size: str.length };
  }, [parsedJson]);

  useEffect(() => {
    if (showInput && inputRef.current) inputRef.current.focus();
  }, [showInput]);

  return (
    <div className="h-screen bg-gray-950 text-gray-200 flex flex-col" style={{ fontFamily: "'Inter', system-ui, sans-serif" }}>
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-2.5 bg-gray-900 border-b border-gray-800">
        <div className="flex items-center gap-3">
          <span className="text-lg font-bold tracking-tight bg-gradient-to-r from-cyan-400 to-purple-400 bg-clip-text" style={{ WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>
            {"{ } Explorer"}
          </span>
          <span className="text-gray-600 text-sm">
            {stats.size.toLocaleString()} chars
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search keys & values…"
              className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm w-64 focus:outline-none focus:border-cyan-600 focus:ring-1 focus:ring-cyan-600/30 placeholder-gray-600 transition-colors"
            />
            {search && (
              <button onClick={() => setSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300">
                ×
              </button>
            )}
          </div>
          <button onClick={expandAll} className="px-2.5 py-1.5 bg-gray-800 hover:bg-gray-700 rounded-lg text-xs text-gray-400 transition-colors" title="Expand all">⊞</button>
          <button onClick={collapseAll} className="px-2.5 py-1.5 bg-gray-800 hover:bg-gray-700 rounded-lg text-xs text-gray-400 transition-colors" title="Collapse all">⊟</button>
          <button
            onClick={() => setShowInput(!showInput)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              showInput ? "bg-cyan-600 hover:bg-cyan-500 text-white" : "bg-gray-800 hover:bg-gray-700 text-gray-300"
            }`}
          >
            {showInput ? "Close" : "Load JSON"}
          </button>
        </div>
      </div>

      {/* jq Query Bar */}
      <QueryBar
        jqPath={jqPath}
        queryHistory={queryHistory}
        onHistorySelect={handleHistorySelect}
        onClear={() => { setSelectedPathArray(null); setSelectedPathStr(null); setShowDetail(false); }}
      />

      {/* Input panel */}
      {showInput && (
        <div className="bg-gray-900 border-b border-gray-800 p-4">
          <textarea
            ref={inputRef}
            value={jsonInput}
            onChange={e => { setJsonInput(e.target.value); setParseError(""); }}
            placeholder='Paste your JSON here…'
            className="w-full h-48 bg-gray-950 border border-gray-700 rounded-lg p-3 font-mono text-sm text-gray-300 focus:outline-none focus:border-cyan-600 resize-none placeholder-gray-700"
            spellCheck={false}
          />
          <div className="flex items-center justify-between mt-2">
            <div className="flex items-center gap-2">
              <button onClick={handleParse} className="px-4 py-1.5 bg-cyan-600 hover:bg-cyan-500 rounded-lg text-sm font-medium text-white transition-colors">
                Parse & Explore
              </button>
              <button onClick={() => { setJsonInput(""); setParseError(""); }}
                className="px-3 py-1.5 bg-gray-800 hover:bg-gray-700 rounded-lg text-sm text-gray-400 transition-colors">
                Clear
              </button>
              <button onClick={() => { try { setJsonInput(JSON.stringify(JSON.parse(jsonInput), null, 2)); } catch {} }}
                className="px-3 py-1.5 bg-gray-800 hover:bg-gray-700 rounded-lg text-sm text-gray-400 transition-colors">
                Format
              </button>
            </div>
            {parseError && <span className="text-red-400 text-sm">{parseError}</span>}
          </div>
        </div>
      )}

      {/* Main content */}
      <div className="flex flex-1 overflow-hidden">
        {/* Tree view */}
        <div className="flex-1 overflow-auto p-2 font-mono text-sm">
          {parsedJson !== null && parsedJson !== undefined ? (
            <TreeNode
              keyName={null}
              value={parsedJson}
              path={["root"]}
              depth={0}
              search={search}
              expandedPaths={expandedPaths}
              toggleExpand={toggleExpand}
              onSelect={handleSelect}
              selectedPath={selectedPathStr}
            />
          ) : (
            <div className="flex items-center justify-center h-full text-gray-600">
              Click "Load JSON" to get started
            </div>
          )}
        </div>

        {/* Detail panel */}
        {showDetail && selectedPathArray && (
          <div className="w-80 flex-shrink-0">
            <DetailPanel
              jqPath={jqPath}
              value={selectedValue}
              onClose={() => { setShowDetail(false); setSelectedPathArray(null); setSelectedPathStr(null); }}
            />
          </div>
        )}
      </div>

      {/* Footer breadcrumb with jq path */}
      <div className="px-4 py-1.5 bg-gray-900 border-t border-gray-800 text-xs font-mono text-gray-500 flex items-center justify-between">
        <div className="flex items-center gap-1">
          {jqPath ? (
            <>
              <span className="text-cyan-600">$</span>
              <span className="text-gray-400">{jqPath}</span>
              {selectedValue !== undefined && !["object", "array"].includes(getType(selectedValue)) && (
                <span className="text-gray-600 ml-2">→ <span className={TYPE_COLORS[getType(selectedValue)].text}>{String(selectedValue)}</span></span>
              )}
            </>
          ) : (
            <span className="text-gray-700">Click any node to generate its jq query path</span>
          )}
        </div>
        {queryHistory.length > 0 && (
          <span className="text-gray-700">{queryHistory.length} paths in history</span>
        )}
      </div>
    </div>
  );
}