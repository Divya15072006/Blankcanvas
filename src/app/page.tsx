"use client";

import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Lock,
  Sparkles,
  Lightbulb,
  BookOpen,
  RotateCcw,
  Send,
  AlertCircle,
  Link2,
  Mic,
  MicOff,
} from "lucide-react";

interface Attempt {
  id: string;
  explanation: string;
  score: number;
  passed: boolean;
  feedback: string;
  matchedTerms: string[];
  missingTerms: string[];
  misconception: string | null;
  createdAt: string;
}

interface ConceptNode {
  id: string;
  slug: string;
  title: string;
  shortPrompt: string;
  hint: string;
  keyTerms: string[];
  x: number;
  y: number;
  status: "LOCKED" | "UNLOCKED" | "MASTERED";
  bestScore: number;
  xpReward: number;
  attempts: Attempt[];
}

interface ConceptEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
}

interface Subject {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  nodes: ConceptNode[];
  edges: ConceptEdge[];
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult:
    | ((event: {
        resultIndex: number;
        results: {
          length: number;
          [index: number]: {
            isFinal: boolean;
            0: { transcript: string };
          };
        };
      }) => void)
    | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export default function BlankCanvasPage() {
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("");
  const [selectedNodeId, setSelectedNodeId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"explain" | "linklab">("explain");

  // Explain tab state
  const [explanation, setExplanation] = useState("");
  const [showHint, setShowHint] = useState(false);
  const [loading, setLoading] = useState(true);
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latestFeedback, setLatestFeedback] = useState<{
    score: number;
    passed: boolean;
    feedback: string;
    matchedTerms: string[];
    missingTerms: string[];
    misconception: string | null;
    unlockedCount: number;
  } | null>(null);

  // Voice-to-text state
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  // LinkLab tab state
  const [fromNodeId, setFromNodeId] = useState<string>("");
  const [toNodeId, setToNodeId] = useState<string>("");
  const [userBridge, setUserBridge] = useState("");
  const [bridging, setBridging] = useState(false);
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [bridgeFeedback, setBridgeFeedback] = useState<{
    score: number;
    feedback: string;
    fromTitle: string;
    toTitle: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  function toggleListening() {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };

    const SpeechRecognition = w.SpeechRecognition || w.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setError(
        "Voice input isn't supported in this browser. Try Chrome or Edge."
      );
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";

    recognition.onresult = (event) => {
      let finalTranscript = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript + " ";
        }
      }
      if (finalTranscript) {
        setExplanation((prev) =>
          prev
            ? `${prev.trimEnd()} ${finalTranscript.trimStart()}`
            : finalTranscript.trimStart()
        );
      }
    };

    recognition.onerror = () => {
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    setError(null);
    recognitionRef.current = recognition;
    recognition.start();
    setIsListening(true);
  }

  async function fetchSubjects() {
    try {
      setLoading(true);
      const res = await fetch("/api/subjects");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load subjects");
      setSubjects(data.subjects || []);
      if (data.subjects?.length && !selectedSubjectId) {
        const firstSubject = data.subjects[0];
        setSelectedSubjectId(firstSubject.id);
        if (firstSubject.nodes?.length) {
          setSelectedNodeId(firstSubject.nodes[0].id);
          setFromNodeId(firstSubject.nodes[0].id);
          if (firstSubject.nodes.length > 1) {
            setToNodeId(firstSubject.nodes[1].id);
          }
        }
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not load data");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchSubjects();
  }, []);

  const currentSubject = subjects.find((s) => s.id === selectedSubjectId);
  const currentNode = currentSubject?.nodes.find(
    (n) => n.id === selectedNodeId
  );

  const masteredCount =
    currentSubject?.nodes.filter((n) => n.status === "MASTERED").length ?? 0;
  const totalNodes = currentSubject?.nodes.length ?? 0;
  const totalXP =
    currentSubject?.nodes
      .filter((n) => n.status === "MASTERED")
      .reduce((sum, n) => sum + n.xpReward, 0) ?? 0;

  async function handleGrade() {
    if (!currentNode || explanation.trim().length < 10) {
      setError("Write at least a short sentence explaining the concept.");
      return;
    }

    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
    }

    try {
      setError(null);
      setGrading(true);
      const res = await fetch("/api/grade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nodeId: currentNode.id,
          explanation: explanation.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Grading failed");

      setLatestFeedback({
        ...data.result,
        unlockedCount: data.unlockedNodeIds?.length ?? 0,
      });

      await fetchSubjects();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Grading failed");
    } finally {
      setGrading(false);
    }
  }

  async function handleBridgeSubmit() {
    if (!fromNodeId || !toNodeId) {
      setBridgeError("Select two concepts to connect.");
      return;
    }
    if (fromNodeId === toNodeId) {
      setBridgeError("Pick two different concepts to build a bridge.");
      return;
    }
    if (userBridge.trim().length < 10) {
      setBridgeError(
        "Write at least a short sentence connecting the two concepts."
      );
      return;
    }

    const fromNode = currentSubject?.nodes.find((n) => n.id === fromNodeId);
    const toNode = currentSubject?.nodes.find((n) => n.id === toNodeId);

    try {
      setBridgeError(null);
      setBridging(true);
      const res = await fetch("/api/bridge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromNodeId,
          toNodeId,
          userBridge: userBridge.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to evaluate bridge");

      setBridgeFeedback({
        score: data.evalResult?.score ?? 0,
        feedback: data.evalResult?.feedback ?? "Nice connection!",
        fromTitle: fromNode?.title ?? "Concept A",
        toTitle: toNode?.title ?? "Concept B",
      });
    } catch (err: unknown) {
      setBridgeError(
        err instanceof Error ? err.message : "Bridge evaluation failed"
      );
    } finally {
      setBridging(false);
    }
  }

  if (loading && subjects.length === 0) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-[#0F294A]">
        <div className="flex items-center gap-3 text-sm font-medium">
          <RotateCcw className="w-4 h-4 animate-spin" />
          Loading your BlankCanvas graph...
        </div>
      </div>
    );
  }

  const NODE_W = 216;
  const NODE_H = 76;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Top Navbar */}
      <header className="bg-white border-b border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#0F294A] text-white flex items-center justify-center font-bold text-sm">
            BC
          </div>
          <div>
            <h1 className="text-lg font-semibold text-[#0F294A] leading-tight">
              BlankCanvas
            </h1>
            <p className="text-xs text-slate-500">
              Explain it back in plain English to unlock the next concept
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {subjects.length > 1 && (
            <select
              value={selectedSubjectId}
              onChange={(e) => {
                if (isListening) {
                  recognitionRef.current?.stop();
                  setIsListening(false);
                }
                const nextId = e.target.value;
                setSelectedSubjectId(nextId);
                const nextSubject = subjects.find((s) => s.id === nextId);
                if (nextSubject?.nodes?.length) {
                  setSelectedNodeId(nextSubject.nodes[0].id);
                  setFromNodeId(nextSubject.nodes[0].id);
                  setToNodeId(
                    nextSubject.nodes[1]?.id ?? nextSubject.nodes[0].id
                  );
                }
                setLatestFeedback(null);
                setBridgeFeedback(null);
                setExplanation("");
                setUserBridge("");
                setShowHint(false);
                setError(null);
                setBridgeError(null);
              }}
              className="rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
            >
              {subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.title}
                </option>
              ))}
            </select>
          )}
          <div className="bg-slate-100 border border-slate-200 rounded-full px-3.5 py-1.5 text-xs font-medium text-[#0F294A]">
            Mastered: {masteredCount}/{totalNodes}
          </div>
          <div className="bg-emerald-50 border border-emerald-200 rounded-full px-3.5 py-1.5 text-xs font-semibold text-emerald-700">
            {totalXP} XP
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="max-w-7xl mx-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Interactive Prerequisite Graph */}
        <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#0F294A]">
              <BookOpen className="w-4 h-4" />
              {currentSubject?.title ?? "Subject Graph"}
            </div>
            <span className="text-xs text-slate-500">
              Click a node to open the explanation drawer
            </span>
          </div>

          <div className="relative p-4 flex-1 min-h-[430px] bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:20px_20px]">
            {currentSubject ? (
              <svg viewBox="0 0 860 400" className="w-full h-full">
                {/* Edges */}
                {currentSubject.edges.map((edge) => {
                  const from = currentSubject.nodes.find(
                    (n) => n.id === edge.fromNodeId
                  );
                  const to = currentSubject.nodes.find(
                    (n) => n.id === edge.toNodeId
                  );
                  if (!from || !to) return null;

                  const isActive = from.status === "MASTERED";
                  return (
                    <line
                      key={edge.id}
                      x1={from.x}
                      y1={from.y}
                      x2={to.x}
                      y2={to.y}
                      stroke={isActive ? "#10b981" : "#cbd5e1"}
                      strokeWidth={isActive ? 3 : 2}
                      strokeDasharray={isActive ? "none" : "6 4"}
                    />
                  );
                })}

                {/* Nodes */}
                {currentSubject.nodes.map((node) => {
                  const isSelected = node.id === selectedNodeId;
                  const fill =
                    node.status === "MASTERED"
                      ? "#ecfdf5"
                      : node.status === "UNLOCKED"
                      ? "#ffffff"
                      : "#f1f5f9";
                  const stroke = isSelected
                    ? "#0F294A"
                    : node.status === "MASTERED"
                    ? "#10b981"
                    : node.status === "UNLOCKED"
                    ? "#64748b"
                    : "#cbd5e1";

                  return (
                    <g
                      key={node.id}
                      transform={`translate(${node.x - NODE_W / 2}, ${node.y - NODE_H / 2})`}
                      onClick={() => {
                        if (isListening) {
                          recognitionRef.current?.stop();
                          setIsListening(false);
                        }
                        setSelectedNodeId(node.id);
                        setActiveTab("explain");
                        setLatestFeedback(null);
                        setExplanation("");
                        setShowHint(false);
                        setError(null);
                      }}
                      className="cursor-pointer"
                    >
                      <rect
                        width={NODE_W}
                        height={NODE_H}
                        rx="12"
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isSelected ? 3 : 2}
                      />
                      <text
                        x="14"
                        y="27"
                        className="text-[11px] font-semibold uppercase tracking-wide"
                        fill={
                          node.status === "MASTERED"
                            ? "#047857"
                            : node.status === "UNLOCKED"
                            ? "#0F294A"
                            : "#64748b"
                        }
                      >
                        {node.status}
                      </text>
                      <text
                        x="14"
                        y="50"
                        className="text-[13px] font-semibold"
                        fill="#0F172A"
                      >
                        {node.title.length > 26
                          ? node.title.slice(0, 26) + "…"
                          : node.title}
                      </text>
                    </g>
                  );
                })}
              </svg>
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">
                No subjects found. Run <code>npx tsx prisma/seed.ts</code> first.
              </div>
            )}
          </div>
        </section>

        {/* Right: Explain-It-Back & LinkLab Drawer */}
        <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col gap-5">
          {/* Tab Switcher */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setActiveTab("explain")}
              className={`flex-1 flex items-center justify-center gap-1.5 text-xs font-semibold py-2 rounded-lg transition ${
                activeTab === "explain"
                  ? "bg-white text-[#0F294A] shadow-sm"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Explain Node
            </button>
            <button
              type="button"
              onClick={() => {
                if (isListening) {
                  recognitionRef.current?.stop();
                  setIsListening(false);
                }
                setActiveTab("linklab");
              }}
              className={`flex-1 flex items-center justify-center gap-1.5 text-xs font-semibold py-2 rounded-lg transition ${
                activeTab === "linklab"
                  ? "bg-white text-[#0F294A] shadow-sm"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              LinkLab
            </button>
          </div>

          {activeTab === "explain" ? (
            currentNode ? (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span
                      className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full mb-2 ${
                        currentNode.status === "MASTERED"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : currentNode.status === "UNLOCKED"
                          ? "bg-sky-50 text-sky-700 border border-sky-200"
                          : "bg-slate-100 text-slate-600 border border-slate-200"
                      }`}
                    >
                      {currentNode.status === "MASTERED" ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : currentNode.status === "LOCKED" ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {currentNode.status}
                    </span>
                    <h2 className="text-xl font-semibold text-[#0F294A]">
                      {currentNode.title}
                    </h2>
                    <p className="text-sm text-slate-600 mt-1">
                      {currentNode.shortPrompt}
                    </p>
                  </div>
                </div>

                {currentNode.status === "LOCKED" ? (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 text-sm text-slate-600 flex items-start gap-3">
                    <Lock className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-slate-800 mb-1">
                        This concept is locked
                      </p>
                      <p>
                        Master the previous connected node(s) on the graph to
                        unlock this topic.
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Hint toggle */}
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowHint((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F294A] hover:underline"
                      >
                        <Lightbulb className="w-3.5 h-3.5" />
                        {showHint ? "Hide hint" : "Need a quick hint?"}
                      </button>
                      {showHint && (
                        <div className="mt-2 bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900">
                          {currentNode.hint}
                        </div>
                      )}
                    </div>

                    {/* Explanation textarea */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Your plain-English explanation
                        </label>
                        <button
                          type="button"
                          onClick={toggleListening}
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border transition ${
                            isListening
                              ? "bg-rose-50 text-rose-700 border-rose-200 animate-pulse"
                              : "bg-slate-50 text-[#0F294A] border-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {isListening ? (
                            <>
                              <MicOff className="w-3.5 h-3.5" />
                              Stop
                            </>
                          ) : (
                            <>
                              <Mic className="w-3.5 h-3.5" />
                              Speak
                            </>
                          )}
                        </button>
                      </div>
                      <textarea
                        value={explanation}
                        onChange={(e) => setExplanation(e.target.value)}
                        rows={5}
                        placeholder="Explain it like you're teaching a friend before an exam..."
                        className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                      />
                    </div>

                    {error && (
                      <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-lg p-3 text-xs flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        {error}
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={grading}
                      onClick={handleGrade}
                      className="w-full bg-[#0F294A] hover:bg-[#173b69] disabled:opacity-60 text-white font-medium text-sm py-3 rounded-xl flex items-center justify-center gap-2 transition"
                    >
                      {grading ? (
                        <>
                          <RotateCcw className="w-4 h-4 animate-spin" />
                          Grading with Gemini...
                        </>
                      ) : (
                        <>
                          <Send className="w-4 h-4" />
                          Grade My Explanation
                        </>
                      )}
                    </button>

                    {/* Grading Feedback Card */}
                    {latestFeedback && (
                      <div
                        className={`rounded-xl border p-4 space-y-3 ${
                          latestFeedback.passed
                            ? "bg-emerald-50 border-emerald-200"
                            : "bg-amber-50 border-amber-200"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold text-slate-900">
                            {latestFeedback.passed
                              ? "Passed! Node Mastered"
                              : "Almost there — try again"}
                          </span>
                          <span className="text-sm font-bold text-[#0F294A]">
                            {latestFeedback.score}/100
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 leading-relaxed">
                          {latestFeedback.feedback}
                        </p>

                        {latestFeedback.unlockedCount > 0 && (
                          <p className="text-xs font-semibold text-emerald-700">
                            Unlocked {latestFeedback.unlockedCount} new node(s) on
                            the graph!
                          </p>
                        )}

                        {latestFeedback.missingTerms?.length > 0 && (
                          <div>
                            <p className="text-[11px] font-semibold text-slate-600 mb-1">
                              Try mentioning:
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {latestFeedback.missingTerms.map((term) => (
                                <span
                                  key={term}
                                  className="text-[11px] bg-white border border-slate-200 px-2 py-0.5 rounded-full text-slate-700"
                                >
                                  {term}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </>
            ) : (
              <p className="text-sm text-slate-500">
                Select a node on the left to start practicing.
              </p>
            )
          ) : (
            /* LinkLab Bridge Challenge Panel */
            <div className="flex flex-col gap-4">
              <div>
                <h2 className="text-xl font-semibold text-[#0F294A]">
                  LinkLab Bridge Challenge
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Pick two concepts and connect them in one crisp sentence.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                    Concept A
                  </label>
                  <select
                    value={fromNodeId}
                    onChange={(e) => setFromNodeId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                  >
                    {currentSubject?.nodes.map((node) => (
                      <option key={node.id} value={node.id}>
                        {node.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                    Concept B
                  </label>
                  <select
                    value={toNodeId}
                    onChange={(e) => setToNodeId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                  >
                    {currentSubject?.nodes.map((node) => (
                      <option key={node.id} value={node.id}>
                        {node.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  How do they connect?
                </label>
                <textarea
                  value={userBridge}
                  onChange={(e) => setUserBridge(e.target.value)}
                  rows={4}
                  placeholder="Write one sentence explaining how Concept A supports or relates to Concept B..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                />
              </div>

              {bridgeError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-lg p-3 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {bridgeError}
                </div>
              )}

              <button
                type="button"
                disabled={bridging}
                onClick={handleBridgeSubmit}
                className="w-full bg-[#0F294A] hover:bg-[#173b69] disabled:opacity-60 text-white font-medium text-sm py-3 rounded-xl flex items-center justify-center gap-2 transition"
              >
                {bridging ? (
                  <>
                    <RotateCcw className="w-4 h-4 animate-spin" />
                    Evaluating Bridge...
                  </>
                ) : (
                  <>
                    <Link2 className="w-4 h-4" />
                    Evaluate Connection
                  </>
                )}
              </button>

              {bridgeFeedback && (
                <div
                  className={`rounded-xl border p-4 space-y-2 ${
                    bridgeFeedback.score >= 70
                      ? "bg-emerald-50 border-emerald-200"
                      : "bg-amber-50 border-amber-200"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      {bridgeFeedback.fromTitle} → {bridgeFeedback.toTitle}
                    </span>
                    <span className="text-sm font-bold text-[#0F294A]">
                      {bridgeFeedback.score}/100
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {bridgeFeedback.feedback}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}