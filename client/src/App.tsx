import { useState, useEffect } from 'react';
import { m, AnimatePresence } from 'framer-motion';
import { AddEntryForm } from './AddEntryForm';
import { EntryList } from './EntryList';
import { PinGate } from './PinGate';
import { fetchAuthStatus, setUnauthorizedHandler } from './api';
import type { ClothesEntry } from './types';
import './App.css';

type AuthState = 'loading' | 'locked' | 'unlocked';

const now = new Date();
export default function App() {
  const [authState, setAuthState] = useState<AuthState>('loading');
  const [addOpen, setAddOpen] = useState(false);
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [addFormBoughtMonth, setAddFormBoughtMonth] = useState(now.getMonth() + 1);
  const [addFormBoughtYear, setAddFormBoughtYear] = useState(now.getFullYear());
  const [filterYear, setFilterYear] = useState(now.getFullYear());
  const [filterMonth, setFilterMonth] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showUnsoldOnly, setShowUnsoldOnly] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [lastVisitedEntryId, setLastVisitedEntryId] = useState<string | null>(null);
  const [lastAddedEntry, setLastAddedEntry] = useState<ClothesEntry | null>(null);

  useEffect(() => {
    setUnauthorizedHandler(() => setAuthState('locked'));
    let cancelled = false;
    fetchAuthStatus()
      .then((status) => {
        if (!cancelled) {
          setAuthState(status.required && !status.authenticated ? 'locked' : 'unlocked');
        }
      })
      .catch(() => {
        if (!cancelled) setAuthState('locked');
      });
    return () => {
      cancelled = true;
      setUnauthorizedHandler(null);
    };
  }, []);

  function handleSelectedEntryIdChange(id: string | null) {
    if (id != null) {
      setLastVisitedEntryId(id);
    }
    setSelectedEntryId(id);
  }

  function handleEntryAdded(entry: ClothesEntry) {
    setLastAddedEntry(entry);
    setLastVisitedEntryId(entry.id);
    setAddOpen(false);
  }

  if (authState === 'loading') {
    return <div className="app" />;
  }

  if (authState === 'locked') {
    return <PinGate onSuccess={() => setAuthState('unlocked')} />;
  }

  return (
    <div className="app">
      <main className="main main-list-view">
        <div className="pages-stack">
          <div className="page">
            <EntryList
              selectedEntryId={selectedEntryId}
              onSelectedEntryIdChange={handleSelectedEntryIdChange}
              filterYear={filterYear}
              filterMonth={filterMonth}
              onFilterYearChange={setFilterYear}
              onFilterMonthChange={setFilterMonth}
              lastAddedEntry={lastAddedEntry}
              lastVisitedEntryId={lastVisitedEntryId}
              searchQuery={searchQuery}
              onSearchQueryChange={setSearchQuery}
              showUnsoldOnly={showUnsoldOnly}
              onShowUnsoldOnlyChange={setShowUnsoldOnly}
              selectedTags={selectedTags}
              onSelectedTagsChange={setSelectedTags}
            />
          </div>
        </div>
      </main>

      <AnimatePresence>
        {addOpen && (
          <m.div
            key="add-overlay"
            className="screen-overlay"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={{ duration: 0.2 }}
          >
            <div className="page">
              <AddEntryForm
                boughtMonth={addFormBoughtMonth}
                boughtYear={addFormBoughtYear}
                onBoughtMonthChange={setAddFormBoughtMonth}
                onBoughtYearChange={setAddFormBoughtYear}
                onAdded={handleEntryAdded}
                onBack={() => setAddOpen(false)}
              />
            </div>
          </m.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {!addOpen && !selectedEntryId && (
          <m.button
            type="button"
            className="fab"
            onClick={() => {
              setSelectedEntryId(null);
              setAddOpen(true);
            }}
            aria-label="Dodaj pozycję"
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0, rotate: 90, transition: { duration: 0.22, ease: [0.4, 0, 1, 1] } }}
            whileTap={{ scale: 0.88 }}
            transition={{ type: 'spring', stiffness: 400, damping: 20 }}
          >
            <span className="fab-icon" aria-hidden>＋</span>
          </m.button>
        )}
      </AnimatePresence>
    </div>
  );
}
