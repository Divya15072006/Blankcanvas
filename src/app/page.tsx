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
  LogOut,
  User as UserIcon,
  X,
  History,
  Trash2,
  Plus,
} from "lucide-react";

interface User {
  id: string;
  name: string;
  email: string;
}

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
  ownerId?: string | null;
  nodes: ConceptNode[];
  edges: ConceptEdge[];
}

interface SavedBridge {
  id: string;
  fromTitle: string;
  fromSubject: string;
  toTitle: string;
  toSubject: string;
  userBridge: string;
  score: number;
  feedback: string;
  createdAt: string;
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
  const [user, setUser] = useState<User | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("");
  const [selectedNodeId, setSelectedNodeId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"explain" | "linklab">("explain");

  // Auth modal state
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Custom Graph Generator modal state
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [genTitle, setGenTitle] = useState("");
  const [genSyllabus, setGenSyllabus] = useState("");
  const [genNodeCount, setGenNodeCount] = useState<4 | 6 | 8>(4);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  // Explain tab state
  const [explanation, setExplanation] = useState("");
  const [showHint, setShowHint] = useState(false);
  const [loading, setLoading] = useState(true);
  const [grading, setGrading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [deletingSubject, setDeletingSubject] = useState(false);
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

  // LinkLab tab state (Cross-Subject supported + Saved History)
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
  const [savedBridges, setSavedBridges] = useState<SavedBridge[]>([]);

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

  async function fetchBridges() {
    try {
      const res = await fetch("/api/bridge");
      const data = await res.json();
      if (res.ok && Array.isArray(data.bridges)) {
        setSavedBridges(data.bridges);
      }
    } catch {
      // Keep existing state silently
    }
  }

  async function fetchSubjects(focusSubjectId?: string) {
    try {
      setLoading(true);
      const res = await fetch("/api/subjects");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load subjects");

      setUser(data.user ?? null);
      const loadedSubjects: Subject[] = data.subjects || [];
      setSubjects(loadedSubjects);

      if (focusSubjectId) {
        const target = loadedSubjects.find((s) => s.id === focusSubjectId);
        if (target) {
          setSelectedSubjectId(target.id);
          if (target.nodes?.length) {
            setSelectedNodeId(target.nodes[0].id);
          }
          return;
        }
      }

      if (
        loadedSubjects.length &&
        (!selectedSubjectId ||
          !loadedSubjects.some((s) => s.id === selectedSubjectId))
      ) {
        const firstSubject = loadedSubjects[0];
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
    fetchBridges();
  }, []);

  async function handleGenerateGraph(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      setShowGenerateModal(false);
      setAuthMode("login");
      setShowAuthModal(true);
      return;
    }

    setGenError(null);
    setGenerating(true);

    try {
      const res = await fetch("/api/subjects/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: genTitle.trim(),
          syllabus: genSyllabus.trim() || undefined,
          nodeCount: genNodeCount,
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        setShowGenerateModal(false);
        setAuthMode("login");
        setShowAuthModal(true);
        return;
      }
      if (!res.ok) throw new Error(data.error || "Failed to generate graph");

      setGenTitle("");
      setGenSyllabus("");
      setGenNodeCount(4);
      setShowGenerateModal(false);
      setLatestFeedback(null);
      setExplanation("");
      setShowHint(false);
      setActiveTab("explain");

      await fetchSubjects(data.subjectId);
    } catch (err: unknown) {
      setGenError(
        err instanceof Error ? err.message : "Failed to generate graph"
      );
    } finally {
      setGenerating(false);
    }
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);

    try {
      const endpoint =
        authMode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        authMode === "login"
          ? { email: authEmail.trim(), password: authPassword }
          : {
              name: authName.trim(),
              email: authEmail.trim(),
              password: authPassword,
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Authentication failed");

      setUser(data.user);
      setShowAuthModal(false);
      setAuthName("");
      setAuthEmail("");
      setAuthPassword("");
      setLatestFeedback(null);
      setBridgeFeedback(null);
      setError(null);
      setBridgeError(null);

      await fetchSubjects();
      await fetchBridges();
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error ? err.message : "Authentication failed"
      );
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setUser(null);
      setLatestFeedback(null);
      setBridgeFeedback(null);
      setSavedBridges([]);
      setExplanation("");
      setUserBridge("");
      setShowHint(false);
      setError(null);
      setBridgeError(null);
      await fetchSubjects();
    } catch {
      setError("Failed to sign out.");
    }
  }

  const currentSubject = subjects.find((s) => s.id === selectedSubjectId);
  const currentNode = currentSubject?.nodes.find(
    (n) => n.id === selectedNodeId
  );

  const isProtectedSubject = currentSubject
    ? ["dbms", "operating systems"].includes(
        currentSubject.title.toLowerCase()
      ) ||
      ["dbms", "operating-systems", "os"].includes(
        currentSubject.slug.toLowerCase()
      )
    : true;

  // All nodes across all subjects for Cross-Subject LinkLab
  const allNodes = subjects.flatMap((subject) =>
    subject.nodes.map((node) => ({
      ...node,
      subjectTitle: subject.title,
    }))
  );

  const masteredCount =
    currentSubject?.nodes.filter((n) => n.status === "MASTERED").length ?? 0;
  const totalNodes = currentSubject?.nodes.length ?? 0;
  const totalXP =
    currentSubject?.nodes
      .filter((n) => n.status === "MASTERED")
      .reduce((sum, n) => sum + n.xpReward, 0) ?? 0;

  const overallMastered = allNodes.filter(
    (n) => n.status === "MASTERED"
  ).length;
  const overallTotalNodes = allNodes.length;
  const overallXP = allNodes
    .filter((n) => n.status === "MASTERED")
    .reduce((sum, n) => sum + n.xpReward, 0);
  const overallPercent =
    overallTotalNodes > 0
      ? Math.round((overallMastered / overallTotalNodes) * 100)
      : 0;

  async function handleResetProgress() {
    if (!user) {
      setAuthMode("login");
      setAuthError(null);
      setShowAuthModal(true);
      return;
    }
    if (!currentSubject) return;

    const confirmed = window.confirm(
      `Reset all your progress and attempts for ${currentSubject.title}?`
    );
    if (!confirmed) return;

    try {
      setResetting(true);
      setError(null);
      const res = await fetch("/api/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subjectId: currentSubject.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to reset progress");

      setLatestFeedback(null);
      setExplanation("");
      setShowHint(false);
      await fetchSubjects();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to reset progress");
    } finally {
      setResetting(false);
    }
  }

  async function handleDeleteSubject() {
    if (!user) {
      setAuthMode("login");
      setAuthError(null);
      setShowAuthModal(true);
      return;
    }
    if (!currentSubject || isProtectedSubject) return;

    const confirmed = window.confirm(
      `Permanently delete the custom graph "${currentSubject.title}" and all its nodes?`
    );
    if (!confirmed) return;

    try {
      setDeletingSubject(true);
      setError(null);
      const res = await fetch(`/api/subjects/${currentSubject.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete graph");

      setLatestFeedback(null);
      setExplanation("");
      setShowHint(false);
      setSelectedSubjectId("");
      setSelectedNodeId("");
      await fetchSubjects();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete graph");
    } finally {
      setDeletingSubject(false);
    }
  }

  async function handleGrade() {
    if (!user) {
      setAuthMode("login");
      setAuthError(null);
      setShowAuthModal(true);
      return;
    }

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
      if (res.status === 401) {
        setAuthMode("login");
        setShowAuthModal(true);
        return;
      }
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
    if (!user) {
      setAuthMode("login");
      setAuthError(null);
      setShowAuthModal(true);
      return;
    }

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

    const fromNode = allNodes.find((n) => n.id === fromNodeId);
    const toNode = allNodes.find((n) => n.id === toNodeId);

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
      if (res.status === 401) {
        setAuthMode("login");
        setShowAuthModal(true);
        return;
      }
      if (!res.ok) throw new Error(data.error || "Failed to evaluate bridge");

      setBridgeFeedback({
        score: data.evalResult?.score ?? 0,
        feedback: data.evalResult?.feedback ?? "Nice connection!",
        fromTitle: fromNode?.title ?? "Concept A",
        toTitle: toNode?.title ?? "Concept B",
      });
      setUserBridge("");
      await fetchBridges();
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

  const NODE_W = totalNodes >= 8 ? 156 : 196;
  const NODE_H = totalNodes >= 8 ? 74 : 80;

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

        <div className="flex flex-wrap items-center gap-3">
          {subjects.length > 0 && (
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
                }
                setLatestFeedback(null);
                setExplanation("");
                setShowHint(false);
                setError(null);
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

          <button
            type="button"
            onClick={() => {
              if (!user) {
                setAuthMode("login");
                setAuthError(null);
                setShowAuthModal(true);
                return;
              }
              setGenError(null);
              setShowGenerateModal(true);
            }}
            className="inline-flex items-center gap-1 rounded-full border border-[#0F294A]/25 bg-sky-50 hover:bg-sky-100 px-3 py-1.5 text-xs font-semibold text-[#0F294A] transition"
          >
            <Plus className="w-3.5 h-3.5" />
            New Graph
          </button>

          <div className="bg-slate-100 border border-slate-200 rounded-full px-3.5 py-1.5 text-xs font-medium text-[#0F294A]">
            Mastered: {masteredCount}/{totalNodes}
          </div>
          <div className="bg-emerald-50 border border-emerald-200 rounded-full px-3.5 py-1.5 text-xs font-semibold text-emerald-700">
            {totalXP} XP
          </div>

          {user ? (
            <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F294A] bg-sky-50 border border-sky-200 px-3 py-1.5 rounded-full">
                <UserIcon className="w-3.5 h-3.5" />
                {user.name}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                title="Sign out"
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-rose-600 px-2.5 py-1.5 rounded-full border border-slate-200 hover:border-rose-200 hover:bg-rose-50 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setAuthMode("login");
                setAuthError(null);
                setShowAuthModal(true);
              }}
              className="bg-[#0F294A] hover:bg-[#173b69] text-white text-xs font-semibold px-4 py-1.5 rounded-full transition"
            >
              Sign In
            </button>
          )}
        </div>
      </header>

      {/* Guest banner */}
      {!user && (
        <div className="bg-sky-50 border-b border-sky-200 px-6 py-2.5 text-center text-xs text-[#0F294A]">
          You are viewing the graph in preview mode.{" "}
          <button
            type="button"
            onClick={() => {
              setAuthMode("register");
              setAuthError(null);
              setShowAuthModal(true);
            }}
            className="font-semibold underline hover:text-[#173b69]"
          >
            Create a free account
          </button>{" "}
          to save your own progress, XP, and LinkLab bridges.
        </div>
      )}

      {/* Main Workspace */}
      <main className="max-w-7xl mx-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Overall Mastery Dashboard Strip */}
        {subjects.length > 0 && (
          <section className="lg:col-span-12 bg-white rounded-2xl border border-slate-200 shadow-sm px-5 py-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Overall Progress
                </span>
                <span className="text-xs font-bold text-[#0F294A]">
                  {overallMastered}/{overallTotalNodes} nodes mastered ({overallPercent}%)
                </span>
              </div>
              <span className="bg-emerald-50 border border-emerald-200 rounded-full px-3 py-1 text-xs font-semibold text-emerald-700">
                Total: {overallXP} XP
              </span>
            </div>

            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0F294A] transition-all duration-300"
                style={{ width: `${overallPercent}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {subjects.map((subject) => {
                const subMastered = subject.nodes.filter(
                  (n) => n.status === "MASTERED"
                ).length;
                const subTotal = subject.nodes.length;
                const isActive = subject.id === selectedSubjectId;

                return (
                  <button
                    key={subject.id}
                    type="button"
                    onClick={() => {
                      if (isListening) {
                        recognitionRef.current?.stop();
                        setIsListening(false);
                      }
                      setSelectedSubjectId(subject.id);
                      if (subject.nodes?.length) {
                        setSelectedNodeId(subject.nodes[0].id);
                      }
                      setLatestFeedback(null);
                      setExplanation("");
                      setShowHint(false);
                      setError(null);
                    }}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                      isActive
                        ? "bg-[#0F294A] text-white border-[#0F294A]"
                        : "bg-slate-50 text-[#0F294A] border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    <span>{subject.title}</span>
                    <span
                      className={`text-[11px] px-1.5 py-0.5 rounded-full ${
                        isActive
                          ? "bg-white/20 text-white"
                          : "bg-white text-slate-600 border border-slate-200"
                      }`}
                    >
                      {subMastered}/{subTotal}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Left: Interactive Prerequisite Graph */}
        <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#0F294A]">
              <BookOpen className="w-4 h-4" />
              {currentSubject?.title ?? "Subject Graph"}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500 hidden sm:inline mr-1">
                Click a node to open the drawer
              </span>
              {user && currentSubject && (
                <button
                  type="button"
                  disabled={resetting}
                  onClick={handleResetProgress}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-rose-600 px-2.5 py-1 rounded-lg border border-slate-200 hover:border-rose-200 hover:bg-rose-50 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {resetting ? "Resetting..." : "Reset"}
                </button>
              )}
              {user && currentSubject && !isProtectedSubject && (
                <button
                  type="button"
                  disabled={deletingSubject}
                  onClick={handleDeleteSubject}
                  className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 hover:text-rose-700 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50/60 hover:bg-rose-50 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {deletingSubject ? "Deleting..." : "Delete Graph"}
                </button>
              )}
            </div>
          </div>

          <div className="relative p-4 flex-1 min-h-[430px] overflow-x-auto bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:20px_20px]">
            {currentSubject ? (
              <svg viewBox="0 0 860 400" className="w-full min-w-[620px] h-full">
                <defs>
                  <marker
                    id="arrow-active"
                    markerWidth="8"
                    markerHeight="8"
                    refX="6"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="#10b981" />
                  </marker>
                  <marker
                    id="arrow-locked"
                    markerWidth="8"
                    markerHeight="8"
                    refX="6"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="#cbd5e1" />
                  </marker>
                </defs>

                {/* Directional Edges */}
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
                      strokeWidth={isActive ? 2.5 : 2}
                      strokeDasharray={isActive ? "none" : "6 4"}
                      markerEnd={
                        isActive ? "url(#arrow-active)" : "url(#arrow-locked)"
                      }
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
                  const badgeColor =
                    node.status === "MASTERED"
                      ? "#10b981"
                      : node.status === "UNLOCKED"
                      ? "#0F294A"
                      : "#94a3b8";

                  const maxChars = totalNodes >= 8 ? 18 : 22;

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
                      className="cursor-pointer transition-opacity hover:opacity-95"
                    >
                      <rect
                        width={NODE_W}
                        height={NODE_H}
                        rx="12"
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isSelected ? 3 : 2}
                      />
                      <circle cx="17" cy="21" r="4.5" fill={badgeColor} />
                      <text
                        x="27"
                        y="24"
                        className="text-[10px] font-semibold uppercase tracking-wide"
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
                        x="12"
                        y="47"
                        className="text-[12px] font-semibold"
                        fill="#0F172A"
                      >
                        {node.title.length > maxChars
                          ? node.title.slice(0, maxChars) + "…"
                          : node.title}
                      </text>
                      <text
                        x="12"
                        y="64"
                        className="text-[10px] font-medium"
                        fill="#64748b"
                      >
                        +{node.xpReward} XP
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
                          {user
                            ? "Grade My Explanation"
                            : "Sign In to Grade Explanation"}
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

                    {/* Attempt History */}
                    {user && currentNode.attempts?.length > 0 && (
                      <div className="pt-3 border-t border-slate-200 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                            <History className="w-3.5 h-3.5" />
                            Your Attempts ({currentNode.attempts.length})
                          </h3>
                          <span className="text-[11px] font-semibold text-[#0F294A]">
                            Best: {currentNode.bestScore}/100
                          </span>
                        </div>
                        <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                          {currentNode.attempts.map((attempt) => (
                            <div
                              key={attempt.id}
                              className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1"
                            >
                              <div className="flex items-center justify-between text-xs">
                                <span
                                  className={`font-semibold ${
                                    attempt.passed
                                      ? "text-emerald-700"
                                      : "text-amber-700"
                                  }`}
                                >
                                  {attempt.score}/100 ·{" "}
                                  {attempt.passed ? "Passed" : "Needs work"}
                                </span>
                                <span className="text-[10px] text-slate-400">
                                  {new Date(
                                    attempt.createdAt
                                  ).toLocaleDateString()}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 line-clamp-2">
                                {attempt.explanation}
                              </p>
                            </div>
                          ))}
                        </div>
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
            /* LinkLab Cross-Subject Bridge Challenge Panel */
            <div className="flex flex-col gap-4">
              <div>
                <h2 className="text-xl font-semibold text-[#0F294A]">
                  LinkLab Bridge Challenge
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Pick any two concepts—even across different subjects—and
                  connect them in one crisp sentence.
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
                    {subjects.map((subject) => (
                      <optgroup key={subject.id} label={subject.title}>
                        {subject.nodes.map((node) => (
                          <option key={node.id} value={node.id}>
                            {node.title}
                          </option>
                        ))}
                      </optgroup>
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
                    {subjects.map((subject) => (
                      <optgroup key={subject.id} label={subject.title}>
                        {subject.nodes.map((node) => (
                          <option key={node.id} value={node.id}>
                            {node.title}
                          </option>
                        ))}
                      </optgroup>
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
                    {user
                      ? "Evaluate Connection"
                      : "Sign In to Evaluate Bridge"}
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

              {/* Saved LinkLab Bridge History */}
              {user && savedBridges.length > 0 && (
                <div className="pt-3 border-t border-slate-200 space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5" />
                    Your Saved Bridges ({savedBridges.length})
                  </h3>
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {savedBridges.map((bridge) => (
                      <div
                        key={bridge.id}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#0F294A] truncate">
                            {bridge.fromTitle} → {bridge.toTitle}
                          </span>
                          <span
                            className={`font-bold shrink-0 ${
                              bridge.score >= 70
                                ? "text-emerald-700"
                                : "text-amber-700"
                            }`}
                          >
                            {bridge.score}/100
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-700 line-clamp-2">
                          {bridge.userBridge}
                        </p>
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>
                            {bridge.fromSubject} · {bridge.toSubject}
                          </span>
                          <span>
                            {new Date(bridge.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </main>

      {/* Custom Syllabus / Topic-to-Graph Generator Modal */}
      {showGenerateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-6 relative">
            <button
              type="button"
              onClick={() => setShowGenerateModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="mb-5">
              <div className="w-9 h-9 rounded-lg bg-[#0F294A] text-white flex items-center justify-center mb-3">
                <Sparkles className="w-4 h-4" />
              </div>
              <h2 className="text-lg font-semibold text-[#0F294A]">
                Generate a Custom Graph
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Enter any subject or paste your syllabus—Gemini will build a
                prerequisite path tailored to your chosen size.
              </p>
            </div>

            <form onSubmit={handleGenerateGraph} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  Subject Title
                </label>
                <input
                  type="text"
                  required
                  value={genTitle}
                  onChange={(e) => setGenTitle(e.target.value)}
                  placeholder="e.g. Computer Networks"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  Graph Size
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {([4, 6, 8] as const).map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => setGenNodeCount(count)}
                      className={`py-2 rounded-xl text-xs font-semibold border transition ${
                        genNodeCount === count
                          ? "bg-[#0F294A] text-white border-[#0F294A]"
                          : "bg-slate-50 text-[#0F294A] border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {count} Nodes
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  Syllabus / Topics (optional)
                </label>
                <textarea
                  rows={4}
                  value={genSyllabus}
                  onChange={(e) => setGenSyllabus(e.target.value)}
                  placeholder="Paste bullet points, chapters, or comma-separated topics..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                />
              </div>

              {genError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-lg p-3 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {genError}
                </div>
              )}

              <button
                type="submit"
                disabled={generating}
                className="w-full bg-[#0F294A] hover:bg-[#173b69] disabled:opacity-60 text-white font-medium text-sm py-2.5 rounded-xl flex items-center justify-center gap-2 transition"
              >
                {generating ? (
                  <>
                    <RotateCcw className="w-4 h-4 animate-spin" />
                    Generating {genNodeCount}-Node Graph...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Build {genNodeCount}-Node Graph
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Sign In / Register Modal */}
      {showAuthModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-6 relative">
            <button
              type="button"
              onClick={() => setShowAuthModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="mb-5">
              <div className="w-9 h-9 rounded-lg bg-[#0F294A] text-white flex items-center justify-center font-bold text-sm mb-3">
                BC
              </div>
              <h2 className="text-lg font-semibold text-[#0F294A]">
                {authMode === "login"
                  ? "Sign in to BlankCanvas"
                  : "Create your student account"}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {authMode === "login"
                  ? "Track your personal concept mastery, XP, and LinkLab history."
                  : "Your progress is kept private and isolated from other students."}
              </p>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-4">
              {authMode === "register" && (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                    Name
                  </label>
                  <input
                    type="text"
                    required
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                    placeholder="Divya"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="student@example.com"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                />
              </div>

              {authError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-lg p-3 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full bg-[#0F294A] hover:bg-[#173b69] disabled:opacity-60 text-white font-medium text-sm py-2.5 rounded-xl flex items-center justify-center gap-2 transition"
              >
                {authLoading ? (
                  <>
                    <RotateCcw className="w-4 h-4 animate-spin" />
                    Please wait...
                  </>
                ) : authMode === "login" ? (
                  "Sign In"
                ) : (
                  "Create Account"
                )}
              </button>
            </form>

            <div className="mt-4 pt-4 border-t border-slate-100 text-center text-xs text-slate-600">
              {authMode === "login" ? (
                <>
                  Don&apos;t have an account?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("register");
                      setAuthError(null);
                    }}
                    className="font-semibold text-[#0F294A] hover:underline"
                  >
                    Create one
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("login");
                      setAuthError(null);
                    }}
                    className="font-semibold text-[#0F294A] hover:underline"
                  >
                    Sign in
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}