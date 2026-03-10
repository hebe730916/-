/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as React from 'react';
import { useState, useEffect, useMemo, useRef, Component } from 'react';
import { motion, AnimatePresence, useMotionValue, useTransform, useAnimation } from 'motion/react';
import { 
  Plus, 
  Trash2, 
  Edit2, 
  RotateCw, 
  Shuffle, 
  Folder as FolderIcon, 
  Save, 
  X, 
  Image as ImageIcon, 
  ChevronLeft,
  ChevronRight,
  Check,
  RefreshCw,
  Settings,
  ArrowLeft,
  CircleCheck,
  CircleX,
  Sparkles,
  Loader2,
  Share2,
  Search
} from 'lucide-react';
import { GoogleGenAI } from "@google/genai";

// --- Types ---

interface Flashcard {
  id: string;
  front: string; // Keep for internal consistency
  back: string;
  imageUrl?: string;
  wrongCount?: number;
}

interface Folder {
  id: string;
  name: string;
  cards: Flashcard[];
  targetPercentage: number;
  cardCount?: number;
}

type AppMode = 'folders' | 'list' | 'study' | 'quiz' | 'wrong_quiz';

// --- Components ---

export default function App() {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [mode, setMode] = useState<AppMode>('folders');
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [editingCard, setEditingCard] = useState<{ card: Flashcard, folderId: string } | null>(null);
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [showShareToast, setShowShareToast] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const [appError, setAppError] = useState<string | null>(null);
  
  // Use a ref to track if data has been successfully loaded from the server
  const hasLoadedFromServer = useRef(false);

  // Initial fetch from API
  useEffect(() => {
    const fetchFolders = async () => {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const sharedFolderId = urlParams.get('folder');
        
        console.log('Fetching from server...');
        const response = await fetch('/api/folders');
        
        let serverData = [];
        if (response.ok) {
          serverData = await response.json();
        }

        const localDataStr = localStorage.getItem('flashcards_folders');
        let finalFolders = [];

        // Normal Load Logic
        if (serverData && Array.isArray(serverData) && serverData.length > 0) {
          finalFolders = serverData;
          console.log('Loaded from server:', serverData.length, 'folders');
        } else if (localDataStr) {
          const localData = JSON.parse(localDataStr);
          if (Array.isArray(localData) && localData.length > 0) {
            finalFolders = localData;
            console.log('Server empty, using local data');
          }
        }

        if (finalFolders.length === 0) {
          finalFolders = [
            { 
              id: 'default', 
              name: '我的第一個主題', 
              cards: [
                { id: '1', front: 'Hello', back: '你好', imageUrl: 'https://picsum.photos/seed/hello/400/300' },
              ],
              targetPercentage: 80
            }
          ];
        }

        setFolders(finalFolders);
        hasLoadedFromServer.current = true;

        if (sharedFolderId) {
          const folderExists = finalFolders.find((f: Folder) => f.id === sharedFolderId);
          if (folderExists) {
            setCurrentFolderId(sharedFolderId);
            setMode('list');
          } else {
            // If it's not in the main list, try to fetch it specifically
            try {
              const res = await fetch(`/api/folders/${sharedFolderId}`);
              if (res.ok) {
                const sharedFolder = await res.json();
                setFolders(prev => [sharedFolder, ...prev]);
                setCurrentFolderId(sharedFolderId);
                setMode('list');
              }
            } catch (e) {
              console.error('Failed to fetch shared folder:', e);
            }
          }
        }
      } catch (error) {
        console.error('Fetch error:', error);
        setSyncError(true);
        setAppError((error as Error).message);
      } finally {
        setIsLoading(false);
      }
    };
    fetchFolders();
  }, []);

  // Global error display
  if (appError) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-3xl p-8 shadow-xl border border-stone-200 text-center space-y-6">
          <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto">
            <X className="w-8 h-8 text-red-600" />
          </div>
          <h1 className="text-2xl font-bold text-stone-900">載入發生錯誤</h1>
          <p className="text-stone-600">
            抱歉，載入資料時發生錯誤。這可能是因為資料量過大或網路連線問題。
          </p>
          <div className="bg-stone-50 p-4 rounded-xl text-left overflow-auto max-h-40">
            <code className="text-xs text-red-500">{appError}</code>
          </div>
          <button 
            onClick={() => window.location.href = window.location.origin}
            className="w-full py-3 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 transition-all"
          >
            重新載入頁面
          </button>
        </div>
      </div>
    );
  }

  // Save to localStorage
  useEffect(() => {
    if (hasLoadedFromServer.current && folders.length > 0) {
      localStorage.setItem('flashcards_folders', JSON.stringify(folders));
    }
  }, [folders]);

  // Save to API (Debounced)
  useEffect(() => {
    // CRITICAL: NEVER save if we haven't finished the initial load
    if (isLoading || !hasLoadedFromServer.current) return; 
    
    const saveData = async () => {
      if (!Array.isArray(folders)) {
        console.error('Folders state is not an array:', folders);
        return;
      }

      setIsSyncing(true);
      setSyncError(false);
      try {
        const response = await fetch('/api/folders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(folders)
        });
        
        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(errorData.details || errorData.error || 'Sync failed');
        }
        
        console.log('Sync successful');
      } catch (error) {
        console.error('Save error:', error);
        setSyncError(true);
      } finally {
        setTimeout(() => setIsSyncing(false), 1000);
      }
    };
    
    const timeout = setTimeout(saveData, 2000); 
    return () => clearTimeout(timeout);
  }, [folders, isLoading]);

  const forceSync = () => {
    if (!isLoading && hasLoadedFromServer.current) {
      setIsSyncing(true);
      setSyncError(false);
      fetch('/api/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(folders)
      })
      .then(res => {
        if (!res.ok) throw new Error('Retry failed');
        setIsSyncing(false);
      })
      .catch(err => {
        console.error(err);
        setSyncError(true);
        setIsSyncing(false);
      });
    }
  };

  const handleShare = () => {
    if (currentFolderId) {
      if (syncError) {
        alert('同步失敗，請先點擊「同步失敗」重試，確保資料已上傳雲端再分享。');
        return;
      }
      
      const shareUrl = `${window.location.origin}?folder=${currentFolderId}`;
      
      navigator.clipboard.writeText(shareUrl).then(() => {
        setShowShareToast(true);
        setTimeout(() => setShowShareToast(false), 3000);
      }).catch(err => {
        console.error('Clipboard error:', err);
        // Fallback
        alert(`分享連結: ${shareUrl}`);
      });
    }
  };

  const currentFolder = useMemo(() => 
    folders.find(f => f.id === currentFolderId) || null
  , [folders, currentFolderId]);

  const handleSelectFolder = async (id: string) => {
    setCurrentFolderId(id);
    setMode('list');
    
    const folder = folders.find(f => f.id === id);
    if (folder && folder.cards.length === 0 && (folder.cardCount || 0) > 0) {
      console.log(`Fetching cards for folder ${id}...`);
      try {
        const res = await fetch(`/api/folders/${id}`);
        if (res.ok) {
          const fullFolder = await res.json();
          setFolders(prev => prev.map(f => f.id === id ? fullFolder : f));
        }
      } catch (e) {
        console.error('Failed to fetch folder cards:', e);
      }
    }
  };

  const handleAddFolder = () => {
    const newFolder: Folder = {
      id: Date.now().toString(),
      name: '',
      cards: [],
      targetPercentage: 80
    };
    setEditingFolder(newFolder);
  };

  const handleSaveFolder = (folder: Folder) => {
    if (folders.find(f => f.id === folder.id)) {
      setFolders(folders.map(f => f.id === folder.id ? folder : f));
    } else {
      setFolders([...folders, folder]);
    }
    setEditingFolder(null);
  };

  const handleDeleteFolder = (id: string) => {
    if (confirm('確定要刪除整個主題資料夾嗎？')) {
      setFolders(folders.filter(f => f.id !== id));
      if (currentFolderId === id) {
        setMode('folders');
        setCurrentFolderId(null);
      }
    }
  };

  const handleAddCard = (folderId: string) => {
    const newCard: Flashcard = {
      id: Date.now().toString(),
      front: '',
      back: '',
      wrongCount: 0
    };
    setEditingCard({ card: newCard, folderId });
  };

  const handleSaveCard = (card: Flashcard, folderId: string) => {
    if (card.id === 'DELETE_ME') {
      const actualCard = editingCard?.card;
      if (actualCard) {
        handleDeleteCard(actualCard.id, folderId);
      }
      setEditingCard(null);
      return;
    }
    setFolders(folders.map(f => {
      if (f.id === folderId) {
        const cardExists = f.cards.find(c => c.id === card.id);
        return {
          ...f,
          cards: cardExists 
            ? f.cards.map(c => c.id === card.id ? card : c)
            : [...f.cards, card]
        };
      }
      return f;
    }));
    setEditingCard(null);
  };

  const handleDeleteCard = (cardId: string, folderId: string) => {
    setFolders(folders.map(f => {
      if (f.id === folderId) {
        return { ...f, cards: f.cards.filter(c => c.id !== cardId) };
      }
      return f;
    }));
  };

  const handleAddBatchCards = (newCards: Flashcard[]) => {
    if (!currentFolderId) return;
    setFolders(folders.map(f => {
      if (f.id === currentFolderId) {
        return { ...f, cards: [...f.cards, ...newCards] };
      }
      return f;
    }));
  };

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 font-sans pb-20">
      {/* Header */}
      <header className="bg-white border-b border-stone-200 sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <div 
            className="flex items-center gap-2 cursor-pointer" 
            onClick={() => { setMode('folders'); setCurrentFolderId(null); }}
          >
            <div className="bg-indigo-600 p-1.5 rounded-lg">
              <RotateCw className="w-5 h-5 text-white" />
            </div>
            <div className="flex flex-col">
              <h1 className="text-xl font-bold tracking-tight leading-none">SwipeCards</h1>
              <div className="flex items-center gap-1 mt-0.5">
                {isSyncing ? (
                  <>
                    <Loader2 className="w-2.5 h-2.5 text-indigo-500 animate-spin" />
                    <span className="text-[10px] text-indigo-500 font-bold">同步中...</span>
                  </>
                ) : syncError ? (
                  <button 
                    onClick={forceSync}
                    className="flex items-center gap-1 hover:bg-red-50 px-1 rounded transition-colors"
                  >
                    <CircleX className="w-2.5 h-2.5 text-red-500" />
                    <span className="text-[10px] text-red-500 font-bold">同步失敗 (點擊重試)</span>
                  </button>
                ) : (
                  <>
                    <Check className="w-2.5 h-2.5 text-emerald-500" />
                    <span className="text-[10px] text-emerald-500 font-bold">已儲存至雲端</span>
                  </>
                )}
              </div>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            <button 
              onClick={handleShare}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-full text-sm font-bold transition-colors"
            >
              <Share2 className="w-4 h-4" />
              <span className="hidden sm:inline">分享連結</span>
            </button>

            {currentFolder && (
              <div className="flex items-center gap-4 ml-2 border-l border-stone-200 pl-4">
                <div className="hidden sm:flex flex-col items-end">
                  <span className="text-xs font-bold text-stone-400 uppercase tracking-widest">目前主題</span>
                  <span className="text-sm font-bold text-indigo-600">{currentFolder.name}</span>
                </div>
                <button 
                  onClick={() => setMode('folders')}
                  className="p-2 hover:bg-stone-100 rounded-full text-stone-500"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Share Toast */}
      <AnimatePresence>
        {showShareToast && (
          <motion.div 
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 bg-stone-900 text-white px-6 py-3 rounded-full shadow-2xl flex items-center gap-3"
          >
            <div className="bg-emerald-500 rounded-full p-1">
              <Check className="w-4 h-4 text-white" />
            </div>
            <span className="font-bold text-sm">連結已複製！您可以分享給別人了</span>
          </motion.div>
        )}
      </AnimatePresence>

      <main className="max-w-5xl mx-auto px-4 py-8">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-4">
            <Loader2 className="w-10 h-10 text-indigo-600 animate-spin" />
            <p className="text-stone-500 font-medium">載入中...</p>
          </div>
        ) : (
          <>
            {mode === 'folders' && (
              <FolderView 
                folders={folders} 
                onAdd={handleAddFolder} 
                onSelect={handleSelectFolder}
                onEdit={setEditingFolder}
                onDelete={handleDeleteFolder}
              />
            )}
            
            {mode === 'list' && currentFolder && (
              <ListView 
                folder={currentFolder} 
                onAdd={() => handleAddCard(currentFolder.id)} 
                onEdit={(card) => setEditingCard({ card, folderId: currentFolder.id })} 
                onDelete={(cardId) => handleDeleteCard(cardId, currentFolder.id)}
                onStartStudy={() => setMode('study')}
                onStartQuiz={() => setMode('quiz')}
                onStartWrongQuiz={() => setMode('wrong_quiz')}
                onAddBatch={handleAddBatchCards}
              />
            )}

            {mode === 'list' && !currentFolder && (
              <div className="flex flex-col items-center justify-center py-20 gap-4">
                <p className="text-stone-500 font-medium">找不到該主題，或正在載入中...</p>
                <button 
                  onClick={() => setMode('folders')}
                  className="text-indigo-600 font-bold hover:underline"
                >
                  返回主題列表
                </button>
              </div>
            )}

            {mode === 'study' && currentFolder && (
              <StudyView 
                cards={currentFolder.cards} 
                onBack={() => setMode('list')} 
                onDelete={(cardId) => handleDeleteCard(cardId, currentFolder.id)}
              />
            )}

            {mode === 'quiz' && currentFolder && (
              <QuizView 
                folder={currentFolder} 
                cards={currentFolder.cards}
                onBack={() => setMode('list')} 
                onDelete={(cardId) => handleDeleteCard(cardId, currentFolder.id)}
                onUpdateCard={(cardId, correct) => {
                  setFolders(folders.map(f => {
                    if (f.id === currentFolder.id) {
                      return {
                        ...f,
                        cards: f.cards.map(c => {
                          if (c.id === cardId) {
                            const currentWrong = c.wrongCount || 0;
                            return { ...c, wrongCount: correct ? Math.max(0, currentWrong - 1) : currentWrong + 1 };
                          }
                          return c;
                        })
                      };
                    }
                    return f;
                  }));
                }}
              />
            )}

            {mode === 'wrong_quiz' && currentFolder && (
              <QuizView 
                folder={currentFolder} 
                cards={currentFolder.cards.filter(c => (c.wrongCount || 0) > 0)}
                onBack={() => setMode('list')} 
                onDelete={(cardId) => handleDeleteCard(cardId, currentFolder.id)}
                isWrongPractice={true}
                onUpdateCard={(cardId, correct) => {
                  setFolders(folders.map(f => {
                    if (f.id === currentFolder.id) {
                      return {
                        ...f,
                        cards: f.cards.map(c => {
                          if (c.id === cardId) {
                            const currentWrong = c.wrongCount || 0;
                            // In wrong practice, if correct, we reduce wrongCount.
                            return { ...c, wrongCount: correct ? Math.max(0, currentWrong - 1) : currentWrong + 1 };
                          }
                          return c;
                        })
                      };
                    }
                    return f;
                  }));
                }}
              />
            )}

            {(mode === 'study' || mode === 'quiz' || mode === 'wrong_quiz') && !currentFolder && (
              <div className="flex flex-col items-center justify-center py-20 gap-4">
                <p className="text-stone-500 font-medium">載入中，或找不到該主題...</p>
                <button 
                  onClick={() => setMode('folders')}
                  className="text-indigo-600 font-bold hover:underline"
                >
                  返回主題列表
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {/* Modals */}
      <AnimatePresence>
        {editingFolder && (
          <FolderEditor 
            folder={editingFolder} 
            onSave={handleSaveFolder} 
            onUpdate={(folder) => {
              setFolders(folders.map(f => f.id === folder.id ? folder : f));
            }}
            onClose={() => setEditingFolder(null)} 
          />
        )}
        {editingCard && (
          <CardEditor 
            card={editingCard.card} 
            onSave={(card) => handleSaveCard(card, editingCard.folderId)} 
            onUpdate={(card) => {
              setFolders(folders.map(f => {
                if (f.id === editingCard.folderId) {
                  const cardExists = f.cards.find(c => c.id === card.id);
                  return {
                    ...f,
                    cards: cardExists 
                      ? f.cards.map(c => c.id === card.id ? card : c)
                      : [...f.cards, card]
                  };
                }
                return f;
              }));
            }}
            onClose={() => setEditingCard(null)} 
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// --- Views ---

function FolderView({ folders, onAdd, onSelect, onEdit, onDelete }: { 
  folders: Folder[], 
  onAdd: () => void, 
  onSelect: (id: string) => void,
  onEdit: (f: Folder) => void,
  onDelete: (id: string) => void
}) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold">學習主題</h2>
        <button 
          onClick={onAdd}
          className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl font-medium transition-all shadow-sm active:scale-95"
        >
          <Plus className="w-5 h-5" />
          新增主題
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {folders.map(folder => (
          <div 
            key={folder.id} 
            className="bg-white p-6 rounded-3xl border border-stone-200 shadow-sm hover:shadow-md transition-all group relative cursor-pointer"
            onClick={() => onSelect(folder.id)}
          >
            <div className="flex items-start justify-between mb-4">
              <div className="bg-indigo-50 p-3 rounded-2xl text-indigo-600">
                <FolderIcon className="w-6 h-6" />
              </div>
              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <button 
                  onClick={(e) => { e.stopPropagation(); onEdit(folder); }}
                  className="p-2 hover:bg-stone-100 rounded-xl text-stone-400 hover:text-indigo-600"
                >
                  <Settings className="w-4 h-4" />
                </button>
                <button 
                  onClick={(e) => { e.stopPropagation(); onDelete(folder.id); }}
                  className="p-2 hover:bg-red-50 rounded-xl text-stone-400 hover:text-red-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
            <h3 className="text-xl font-bold mb-1">{folder.name || '未命名主題'}</h3>
            <p className="text-stone-500 text-sm font-medium">
              {folder.cards.length > 0 ? folder.cards.length : (folder.cardCount || 0)} 張卡片
            </p>
            <div className="mt-4 pt-4 border-t border-stone-50 flex items-center justify-between">
              <span className="text-xs font-bold text-stone-400 uppercase tracking-widest">目標準確率</span>
              <span className="text-sm font-bold text-emerald-600">{folder.targetPercentage}%</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ListView({ folder, onAdd, onEdit, onDelete, onStartStudy, onStartQuiz, onStartWrongQuiz, onAddBatch }: { 
  folder: Folder, 
  onAdd: () => void, 
  onEdit: (c: Flashcard) => void,
  onDelete: (cardId: string) => void,
  onStartStudy: () => void,
  onStartQuiz: () => void,
  onStartWrongQuiz: () => void,
  onAddBatch: (cards: Flashcard[]) => void
}) {
  const [isGenerating, setIsGenerating] = useState(false);
  const [visibleCount, setVisibleCount] = useState(30);
  const [searchQuery, setSearchQuery] = useState('');

  const filteredCards = useMemo(() => {
    if (!searchQuery.trim()) return folder.cards;
    const query = searchQuery.toLowerCase();
    return folder.cards.filter(c => 
      (c.front || '').toLowerCase().includes(query) || 
      (c.back || '').toLowerCase().includes(query)
    );
  }, [folder.cards, searchQuery]);

  const displayedCards = useMemo(() => 
    filteredCards.slice(0, visibleCount)
  , [filteredCards, visibleCount]);

  const wrongCardsCount = folder.cards.filter(c => (c.wrongCount || 0) > 0).length;

  const handleAIBatchGenerate = async () => {
    const topic = prompt(`請輸入主題 (例如: "基礎日文單字" 或 "化學元素週期表"):`, folder.name);
    if (!topic) return;

    setIsGenerating(true);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });
      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: `Generate 10 flashcards for the topic: "${topic}". 
        Return the result as a JSON array of objects with "back" (the answer/definition) and "front" (the question/term, but for this app we use "back" as the primary text and "front" is usually empty or for images). 
        Actually, for this app, "back" is the main text. 
        Please provide a JSON array like this: [{"back": "term1"}, {"back": "term2"}, ...]. 
        Make the terms educational and relevant to the topic.`,
        config: {
          responseMimeType: "application/json"
        }
      });

      const text = response.text;
      const generatedData = JSON.parse(text);
      
      if (Array.isArray(generatedData)) {
        const newCards: Flashcard[] = generatedData.map((item: any) => ({
          id: Math.random().toString(36).substr(2, 9),
          front: '',
          back: item.back || item.term || '',
          wrongCount: 0
        }));
        onAddBatch(newCards);
      }
    } catch (error) {
      console.error('AI Batch Generation Error:', error);
      alert('AI 生成失敗，請稍後再試。');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold">{folder.name}</h2>
          <p className="text-stone-500 font-medium">{folder.cards.length} 張卡片</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative flex-1 sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" />
            <input 
              type="text"
              placeholder="搜尋卡片..."
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setVisibleCount(30); }}
              className="w-full pl-9 pr-4 py-2 rounded-xl border border-stone-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-sm"
            />
          </div>
          <button 
            onClick={handleAIBatchGenerate}
            disabled={isGenerating}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-indigo-50 text-indigo-600 border border-indigo-100 hover:bg-indigo-100 px-4 py-2 rounded-xl font-bold transition-all disabled:opacity-50"
          >
            {isGenerating ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5" />}
            {isGenerating ? '生成中...' : 'AI 批量生成'}
          </button>
          <button 
            onClick={onStartStudy}
            disabled={folder.cards.length === 0}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-white border border-stone-200 hover:bg-stone-50 px-4 py-2 rounded-xl font-bold transition-all disabled:opacity-50"
          >
            <RotateCw className="w-5 h-5" />
            翻面練習
          </button>
          {wrongCardsCount > 0 && (
            <button 
              onClick={onStartWrongQuiz}
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-red-50 text-red-600 border border-red-100 hover:bg-red-100 px-4 py-2 rounded-xl font-bold transition-all shadow-sm"
            >
              <CircleX className="w-5 h-5" />
              錯題練習 ({wrongCardsCount})
            </button>
          )}
          <button 
            onClick={onStartQuiz}
            disabled={folder.cards.length === 0}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl font-bold transition-all shadow-sm disabled:opacity-50"
          >
            <Shuffle className="w-5 h-5" />
            開始測驗
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <button 
          onClick={onAdd}
          className="aspect-video rounded-2xl border-2 border-dashed border-stone-200 flex flex-col items-center justify-center gap-2 text-stone-400 hover:border-indigo-400 hover:text-indigo-600 hover:bg-indigo-50 transition-all"
        >
          <Plus className="w-8 h-8" />
          <span className="font-bold">新增卡片</span>
        </button>

        {displayedCards.map(card => (
          <div key={card.id} className="bg-white p-4 rounded-2xl border border-stone-200 shadow-sm hover:shadow-md transition-shadow group relative">
            <div className="aspect-video rounded-xl overflow-hidden mb-4 bg-stone-100 flex items-center justify-center border border-stone-100">
              {card.imageUrl ? (
                <img src={card.imageUrl} alt="Flashcard front" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <ImageIcon className="w-8 h-8 text-stone-300" />
              )}
            </div>
            <div className="space-y-1 mb-6">
              <div className="text-xs font-bold text-emerald-600 uppercase tracking-wider">背面 (答案)</div>
              <div className="text-lg font-semibold truncate">{card.back || '(未設定答案)'}</div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-4 border-t border-stone-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
              <button 
                onClick={() => onEdit(card)}
                className="p-2 hover:bg-stone-100 rounded-lg text-stone-600 transition-colors"
              >
                <Edit2 className="w-4 h-4" />
              </button>
              <button 
                onClick={() => onDelete(card.id)}
                className="p-2 hover:bg-red-50 rounded-lg text-red-600 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {visibleCount < filteredCards.length && (
        <div className="flex justify-center py-8">
          <button 
            onClick={() => setVisibleCount(prev => prev + 30)}
            className="px-8 py-3 bg-white border border-stone-200 rounded-xl font-bold text-stone-600 hover:bg-stone-50 transition-all shadow-sm"
          >
            載入更多卡片 ({filteredCards.length - visibleCount} 剩餘)
          </button>
        </div>
      )}
    </div>
  );
}

function StudyView({ cards, onBack, onDelete }: { cards: Flashcard[], onBack: () => void, onDelete: (id: string) => void }) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  const card = cards[currentIndex];

  const handleNext = () => {
    setIsFlipped(false);
    setTimeout(() => {
      setCurrentIndex((prev) => (prev + 1) % cards.length);
    }, 150);
  };

  const handlePrev = () => {
    setIsFlipped(false);
    setTimeout(() => {
      setCurrentIndex((prev) => (prev - 1 + cards.length) % cards.length);
    }, 150);
  };

  const handleDelete = () => {
    if (confirm('確定要刪除這張卡片嗎？')) {
      onDelete(card.id);
      if (cards.length === 1) {
        onBack();
      } else {
        handleNext();
      }
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-8">
      <div className="flex items-center justify-between">
        <button onClick={onBack} className="flex items-center gap-2 text-stone-500 font-bold hover:text-stone-900 transition-colors">
          <ChevronLeft className="w-5 h-5" />
          返回列表
        </button>
        <div className="flex items-center gap-4">
          <button 
            onClick={handleDelete}
            className="p-2 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-full transition-all"
            title="刪除此卡片"
          >
            <Trash2 className="w-5 h-5" />
          </button>
          <div className="text-stone-500 font-medium">
            {currentIndex + 1} / {cards.length}
          </div>
        </div>
      </div>

      <div 
        className="relative h-[450px] cursor-pointer perspective-1000"
        onClick={() => setIsFlipped(!isFlipped)}
      >
        <motion.div
          className="w-full h-full relative preserve-3d transition-transform duration-500"
          animate={{ rotateY: isFlipped ? 180 : 0 }}
          transition={{ type: 'spring', stiffness: 260, damping: 20 }}
        >
          {/* Front */}
          <div className="absolute inset-0 backface-hidden bg-white rounded-3xl border-2 border-stone-200 shadow-xl flex flex-col items-center justify-center p-8 text-center overflow-hidden">
            {card.imageUrl ? (
              <img src={card.imageUrl} alt="Flashcard front" className="w-full h-full object-contain pointer-events-none" referrerPolicy="no-referrer" />
            ) : (
              <div className="text-center space-y-4">
                <ImageIcon className="w-16 h-16 text-stone-200 mx-auto" />
                <p className="text-stone-400 font-medium">無正面圖片</p>
              </div>
            )}
            <div className="absolute bottom-6 left-1/2 -translate-x-1/2 text-stone-400 text-xs font-bold uppercase tracking-widest bg-white/90 px-4 py-2 rounded-full backdrop-blur-sm border border-stone-100 shadow-sm">
              點擊翻面
            </div>
          </div>

          {/* Back */}
          <div 
            className="absolute inset-0 backface-hidden bg-indigo-600 rounded-3xl border-2 border-indigo-700 shadow-xl flex flex-col items-center justify-center p-8 text-center text-white"
            style={{ transform: 'rotateY(180deg)' }}
          >
            <div className="text-xs font-bold text-indigo-200 uppercase tracking-widest mb-4">答案</div>
            <div className="text-4xl font-bold leading-tight">{card.back}</div>
            <div className="absolute bottom-6 left-1/2 -translate-x-1/2 text-indigo-200 text-xs font-bold uppercase tracking-widest bg-indigo-700/50 px-4 py-2 rounded-full border border-indigo-500/30">
              點擊翻回正面
            </div>
          </div>
        </motion.div>
      </div>

      <div className="flex items-center justify-center gap-6">
        <button 
          onClick={handlePrev}
          className="p-4 rounded-full bg-white border border-stone-200 shadow-sm hover:bg-stone-50 transition-colors"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>
        <button 
          onClick={handleNext}
          className="p-4 rounded-full bg-white border border-stone-200 shadow-sm hover:bg-stone-50 transition-colors"
        >
          <ChevronRight className="w-6 h-6" />
        </button>
      </div>
    </div>
  );
}

function QuizView({ folder, cards: initialCards, onBack, onDelete, onUpdateCard, isWrongPractice = false }: { 
  folder: Folder, 
  cards: Flashcard[],
  onBack: () => void, 
  onDelete: (id: string) => void,
  onUpdateCard: (cardId: string, correct: boolean) => void,
  isWrongPractice?: boolean
}) {
  // Use state to keep the cards stable during a single session
  const [sessionCards, setSessionCards] = useState<Flashcard[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [score, setScore] = useState({ correct: 0, total: 0 });
  const [isFinished, setIsFinished] = useState(false);

  // Initialize or Restart the session
  const initSession = (cardsToUse: Flashcard[]) => {
    const shuffled = [...cardsToUse].sort(() => Math.random() - 0.5);
    setSessionCards(shuffled);
    setCurrentIndex(0);
    setScore({ correct: 0, total: 0 });
    setIsFinished(false);
    setIsFlipped(false);
  };

  // Initial load
  useEffect(() => {
    if (sessionCards.length === 0 && initialCards.length > 0 && !isFinished) {
      initSession(initialCards);
    }
  }, [initialCards]);

  const card = sessionCards[currentIndex];

  const x = useMotionValue(0);
  const rotate = useTransform(x, [-200, 200], [-25, 25]);
  const opacity = useTransform(x, [-200, -150, 0, 150, 200], [0, 1, 1, 1, 0]);
  const bgX = useTransform(x, [-100, 0, 100], ["#fee2e2", "#ffffff", "#dcfce7"]);

  const controls = useAnimation();

  useEffect(() => {
    if (card) {
      controls.set({ x: 0, opacity: 1, scale: 1 });
    }
  }, [card?.id, controls]);

  if (sessionCards.length === 0 && !isFinished) {
    return (
      <div className="max-w-md mx-auto text-center py-20">
        <p className="text-stone-500 font-medium">沒有卡片可以測驗。</p>
        <button onClick={onBack} className="mt-4 text-indigo-600 font-bold">返回</button>
      </div>
    );
  }

  const handleGrade = async (correct: boolean) => {
    // Update wrongCount in parent state (this won't affect our stable sessionCards)
    onUpdateCard(card.id, correct);

    // Animate the card off-screen
    await controls.start({ 
      x: correct ? 1000 : -1000, 
      opacity: 0, 
      scale: 0.5, 
      transition: { duration: 0.3, ease: "easeOut" } 
    });
    
    setScore(prev => ({ correct: prev.correct + (correct ? 1 : 0), total: prev.total + 1 }));
    setIsFlipped(false);
    x.set(0);
    
    if (currentIndex + 1 < sessionCards.length) {
      setCurrentIndex(prev => prev + 1);
    } else {
      setIsFinished(true);
    }
  };

  const handleDragEnd = (_: any, info: any) => {
    const xPos = x.get();
    const velocity = info.velocity.x;
    const threshold = 80;
    const velocityThreshold = 500;

    if (xPos > threshold || velocity > velocityThreshold) {
      handleGrade(true);
    } else if (xPos < -threshold || velocity < -velocityThreshold) {
      handleGrade(false);
    }
  };

  const handleDelete = () => {
    if (confirm('確定要刪除這張卡片嗎？')) {
      onDelete(card.id);
      // Remove from current session too
      const newSession = sessionCards.filter(c => c.id !== card.id);
      if (newSession.length === 0) {
        onBack();
      } else {
        setSessionCards(newSession);
        if (currentIndex >= newSession.length) {
          setIsFinished(true);
        }
      }
    }
  };

  if (isFinished) {
    const accuracy = score.total > 0 ? Math.round((score.correct / score.total) * 100) : 0;
    const passed = accuracy >= folder.targetPercentage;
    // Check if there are still wrong cards in the folder for a potential restart
    const remainingWrongCards = folder.cards.filter(c => (c.wrongCount || 0) > 0);

    return (
      <div className="max-w-md mx-auto text-center space-y-8 py-12">
        <motion.div 
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="bg-white p-8 rounded-3xl shadow-xl border border-stone-200 space-y-6"
        >
          <div className={`w-20 h-20 rounded-full flex items-center justify-center mx-auto ${passed ? 'bg-emerald-100 text-emerald-600' : 'bg-red-100 text-red-600'}`}>
            {passed ? <Check className="w-10 h-10" /> : <X className="w-10 h-10" />}
          </div>
          <h2 className="text-3xl font-bold">
            {isWrongPractice ? '錯題練習結束' : (passed ? '達成目標！' : '再接再厲！')}
          </h2>
          <div className="space-y-2">
            <div className={`text-6xl font-black ${passed ? 'text-emerald-600' : 'text-red-600'}`}>
              {accuracy}%
            </div>
            <p className="text-stone-500 font-medium">
              {isWrongPractice ? `本次練習答對: ${score.correct}/${score.total}` : `目標: ${folder.targetPercentage}% | 答對: ${score.correct}/${score.total}`}
            </p>
          </div>
          <div className="flex flex-col gap-3">
            {remainingWrongCards.length > 0 && (
              <button 
                onClick={() => initSession(remainingWrongCards)}
                className="w-full py-4 rounded-2xl bg-red-600 text-white font-bold hover:bg-red-700 transition-all shadow-lg active:scale-95 flex items-center justify-center gap-2"
              >
                <CircleX className="w-5 h-5" />
                重新練習錯題 ({remainingWrongCards.length})
              </button>
            )}
            <button 
              onClick={() => initSession(initialCards)}
              className="w-full py-4 rounded-2xl bg-indigo-600 text-white font-bold hover:bg-indigo-700 transition-all shadow-lg active:scale-95 flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-5 h-5" />
              重新測驗全部
            </button>
            <button 
              onClick={onBack}
              className="w-full py-4 rounded-2xl bg-stone-100 text-stone-600 font-bold hover:bg-stone-200 transition-all"
            >
              返回列表
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-8 overflow-hidden px-4">
      <div className="flex items-center justify-between">
        <button onClick={onBack} className="flex items-center gap-2 text-stone-500 font-bold hover:text-stone-900 transition-colors">
          <ChevronLeft className="w-5 h-5" />
          退出
        </button>
        <div className="flex items-center gap-4">
          <button 
            onClick={handleDelete}
            className="p-2 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-full transition-all"
            title="刪除此卡片"
          >
            <Trash2 className="w-5 h-5" />
          </button>
          <div className="text-stone-500 font-medium">
            {currentIndex + 1} / {sessionCards.length}
          </div>
          <div className="px-3 py-1 bg-emerald-100 text-emerald-700 rounded-full text-sm font-bold">
            得分: {score.correct}
          </div>
        </div>
      </div>

      <div className="relative h-[500px] flex items-center justify-center">
        {/* Swipe Indicators */}
        <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 flex justify-between px-4 pointer-events-none z-0 opacity-20">
          <div className="flex flex-col items-center gap-2 text-red-500">
            <CircleX className="w-12 h-12" />
            <span className="font-black">答錯 (左滑)</span>
          </div>
          <div className="flex flex-col items-center gap-2 text-emerald-500">
            <CircleCheck className="w-12 h-12" />
            <span className="font-black">答對 (右滑)</span>
          </div>
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={card.id}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.9}
            style={{ x, rotate, opacity }}
            onDragEnd={handleDragEnd}
            animate={controls}
            className="w-full max-w-sm h-full relative z-10 perspective-1000 cursor-grab active:cursor-grabbing"
          >
            <motion.div
              className="w-full h-full relative preserve-3d transition-transform duration-500"
              animate={{ rotateY: isFlipped ? 180 : 0 }}
              style={{ backgroundColor: bgX }}
              onTap={(e) => {
                // Only flip if not dragging much
                if (Math.abs(x.get()) < 10) {
                  setIsFlipped(!isFlipped);
                }
              }}
            >
              {/* Front */}
              <div className="absolute inset-0 backface-hidden bg-white rounded-3xl border-2 border-stone-200 shadow-2xl flex flex-col items-center justify-center p-8 text-center overflow-hidden">
                {card.imageUrl ? (
                  <img src={card.imageUrl} alt="Quiz question" className="w-full h-full object-contain pointer-events-none" referrerPolicy="no-referrer" />
                ) : (
                  <div className="text-center space-y-4">
                    <ImageIcon className="w-16 h-16 text-stone-200 mx-auto" />
                    <p className="text-stone-400 font-medium">無正面圖片</p>
                  </div>
                )}
                <div className="absolute bottom-6 left-1/2 -translate-x-1/2 text-stone-400 text-xs font-bold uppercase tracking-widest bg-white/90 px-4 py-2 rounded-full backdrop-blur-sm border border-stone-100">
                  點擊翻面
                </div>
              </div>

              {/* Back */}
              <div 
                className="absolute inset-0 backface-hidden bg-indigo-600 rounded-3xl border-2 border-indigo-700 shadow-2xl flex flex-col items-center justify-center p-8 text-center text-white"
                style={{ transform: 'rotateY(180deg)' }}
              >
                <div className="text-xs font-bold text-indigo-200 uppercase tracking-widest mb-4">答案</div>
                <div className="text-4xl font-bold leading-tight">{card.back}</div>
                <div className="absolute bottom-6 left-1/2 -translate-x-1/2 text-indigo-200 text-xs font-bold uppercase tracking-widest bg-indigo-700/50 px-4 py-2 rounded-full border border-indigo-500/30">
                  左滑 X | 右滑 O
                </div>
              </div>
            </motion.div>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="flex items-center justify-center gap-12 pt-4">
        <button 
          onClick={() => handleGrade(false)}
          className="w-16 h-16 rounded-full bg-white border-2 border-red-100 text-red-500 flex items-center justify-center shadow-lg hover:bg-red-50 transition-all active:scale-90"
        >
          <CircleX className="w-8 h-8" />
        </button>
        <button 
          onClick={() => handleGrade(true)}
          className="w-16 h-16 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-lg hover:bg-emerald-700 transition-all active:scale-90"
        >
          <CircleCheck className="w-8 h-8" />
        </button>
      </div>
    </div>
  );
}

// --- Editors ---

function FolderEditor({ folder, onSave, onUpdate, onClose }: { 
  folder: Folder, 
  onSave: (f: Folder) => void, 
  onUpdate: (f: Folder) => void,
  onClose: () => void 
}) {
  const [formData, setFormData] = useState<Folder>({ ...folder });
  const [isSaving, setIsSaving] = useState(false);

  // Auto-save effect
  useEffect(() => {
    if (JSON.stringify(formData) === JSON.stringify(folder)) return;

    const timeout = setTimeout(() => {
      setIsSaving(true);
      onUpdate(formData);
      setTimeout(() => setIsSaving(false), 500);
    }, 1000);

    return () => clearTimeout(timeout);
  }, [formData, folder, onUpdate]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden"
      >
        <div className="p-6 border-b border-stone-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h3 className="text-xl font-bold">主題設定</h3>
            {isSaving && (
              <span className="flex items-center gap-1 text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded-md animate-pulse">
                <Save className="w-3 h-3" />
                儲存中...
              </span>
            )}
          </div>
          <button onClick={onClose} className="p-2 hover:bg-stone-100 rounded-full transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <div className="space-y-2">
            <label className="text-sm font-bold text-stone-500 uppercase tracking-wider">主題名稱</label>
            <input 
              type="text"
              value={formData.name}
              onChange={e => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-4 py-3 rounded-xl border border-stone-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all"
              placeholder="例如: 基礎日文、水果單字..."
              autoFocus
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-bold text-stone-500 uppercase tracking-wider">目標準確率</label>
              <span className="text-lg font-bold text-indigo-600">{formData.targetPercentage}%</span>
            </div>
            <input 
              type="range"
              min="0"
              max="100"
              step="5"
              value={formData.targetPercentage}
              onChange={e => setFormData({ ...formData, targetPercentage: parseInt(e.target.value) })}
              className="w-full h-2 bg-stone-100 rounded-lg appearance-none cursor-pointer accent-indigo-600"
            />
            <p className="text-xs text-stone-400">測驗結束時，若達到此百分比即視為達成目標。</p>
          </div>
        </div>

        <div className="p-6 bg-stone-50 border-t border-stone-100 flex justify-end gap-3">
          <button 
            onClick={() => onSave(formData)}
            className="px-6 py-2.5 rounded-xl font-medium bg-indigo-600 text-white hover:bg-indigo-700 transition-colors flex items-center gap-2"
          >
            <Check className="w-5 h-5" />
            完成
          </button>
        </div>
      </motion.div>
    </div>
  );
}

function CardEditor({ card, onSave, onUpdate, onClose }: { 
  card: Flashcard, 
  onSave: (c: Flashcard) => void, 
  onUpdate: (c: Flashcard) => void,
  onClose: () => void 
}) {
  const [formData, setFormData] = useState<Flashcard>({ ...card });
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Auto-save effect
  useEffect(() => {
    // Don't auto-save if it's the initial load or if we're generating an image
    if (JSON.stringify(formData) === JSON.stringify(card) || isGenerating) return;

    const timeout = setTimeout(() => {
      setIsSaving(true);
      onUpdate(formData);
      // Simulate a brief saving state for UI feedback
      setTimeout(() => setIsSaving(false), 500);
    }, 1000);

    return () => clearTimeout(timeout);
  }, [formData, card, onUpdate, isGenerating]);

  const handleGenerateAIImage = async () => {
    if (!formData.back) {
      alert('請先輸入背面(答案)作為 AI 生成圖片的關鍵字');
      return;
    }

    setIsGenerating(true);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: {
          parts: [
            {
              text: `Generate a clear, educational, and visually appealing illustration for the word or concept: "${formData.back}". The image should be suitable for a learning flashcard.`,
            },
          ],
        },
      });

      let foundImage = false;
      if (response.candidates && response.candidates[0].content.parts) {
        for (const part of response.candidates[0].content.parts) {
          if (part.inlineData) {
            const base64Data = part.inlineData.data;
            setFormData(prev => ({ ...prev, imageUrl: `data:image/png;base64,${base64Data}` }));
            foundImage = true;
            break;
          }
        }
      }

      if (!foundImage) {
        throw new Error('AI 未能生成圖片，請稍後再試。');
      }
    } catch (error) {
      console.error('AI Generation Error:', error);
      alert('AI 圖片生成失敗，請檢查網路或稍後再試。');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        alert('圖片大小不能超過 2MB');
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        setFormData(prev => ({ ...prev, imageUrl: reader.result as string }));
      };
      reader.readAsDataURL(file);
    }
  };

  const handleDelete = () => {
    if (confirm('確定要刪除這張卡片嗎？')) {
      onSave({ ...formData, id: 'DELETE_ME' });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden"
      >
        <div className="p-6 border-b border-stone-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h3 className="text-xl font-bold">編輯單字卡</h3>
            {isSaving && (
              <span className="flex items-center gap-1 text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded-md animate-pulse">
                <Save className="w-3 h-3" />
                自動儲存中...
              </span>
            )}
          </div>
          <button onClick={onClose} className="p-2 hover:bg-stone-100 rounded-full transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-bold text-stone-500 uppercase tracking-wider">正面圖片</label>
              <button 
                onClick={handleGenerateAIImage}
                disabled={isGenerating || !formData.back}
                className="text-xs font-bold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 bg-indigo-50 px-3 py-1.5 rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isGenerating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {isGenerating ? '生成中...' : 'AI 生成圖片'}
              </button>
            </div>
            <input 
              type="file" 
              ref={fileInputRef}
              onChange={handleFileChange}
              accept="image/*"
              className="hidden"
            />
            <div 
              onClick={() => fileInputRef.current?.click()}
              className="aspect-video rounded-2xl border-2 border-dashed border-stone-200 bg-stone-50 flex flex-col items-center justify-center cursor-pointer hover:border-indigo-400 hover:bg-indigo-50 transition-all overflow-hidden group relative"
            >
              {isGenerating ? (
                <div className="flex flex-col items-center gap-3">
                  <div className="w-12 h-12 bg-indigo-100 rounded-full flex items-center justify-center animate-pulse">
                    <Sparkles className="w-6 h-6 text-indigo-600" />
                  </div>
                  <p className="text-sm font-bold text-indigo-600">AI 正在為您構思圖片...</p>
                </div>
              ) : formData.imageUrl ? (
                <>
                  <img src={formData.imageUrl} alt="Preview" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                  <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    <div className="bg-white/90 px-4 py-2 rounded-full text-sm font-bold flex items-center gap-2 shadow-lg">
                      <ImageIcon className="w-4 h-4" />
                      更換圖片
                    </div>
                  </div>
                </>
              ) : (
                <div className="text-center space-y-2">
                  <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center mx-auto shadow-sm">
                    <Plus className="w-6 h-6 text-stone-400" />
                  </div>
                  <p className="text-sm font-medium text-stone-500">點擊上傳圖片</p>
                  <p className="text-xs text-stone-400">支援 JPG, PNG (最大 2MB)</p>
                </div>
              )}
            </div>
            {formData.imageUrl && (
              <button 
                onClick={() => setFormData({ ...formData, imageUrl: '' })}
                className="text-xs font-bold text-red-500 hover:text-red-600 flex items-center gap-1 mt-2"
              >
                <Trash2 className="w-3 h-3" />
                移除圖片
              </button>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-sm font-bold text-stone-500 uppercase tracking-wider">背面 (解釋/答案)</label>
            <textarea 
              value={formData.back}
              onChange={e => setFormData({ ...formData, back: e.target.value })}
              className="w-full px-4 py-3 rounded-xl border border-stone-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all min-h-[120px]"
              placeholder="輸入答案或解釋..."
            />
          </div>
        </div>

        <div className="p-6 bg-stone-50 border-t border-stone-100 flex items-center justify-between">
          <button 
            onClick={handleDelete}
            className="px-4 py-2.5 rounded-xl font-medium text-red-500 hover:bg-red-50 transition-colors flex items-center gap-2"
          >
            <Trash2 className="w-4 h-4" />
            刪除卡片
          </button>
          <div className="flex gap-3">
            <button 
              onClick={() => onSave(formData)}
              className="px-6 py-2.5 rounded-xl font-medium bg-indigo-600 text-white hover:bg-indigo-700 transition-colors flex items-center gap-2"
            >
              <Check className="w-5 h-5" />
              完成
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
