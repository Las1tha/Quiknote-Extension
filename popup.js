// Quick Notes Pro - popup.js
// Features: multiple notes, dark mode, export/import, autosave, chrome.storage.sync, search

// Helpers
const $ = sel => document.querySelector(sel);
const escapeHTML = s => (s||"").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// UI elements
const notesListEl = $('#notesList');
const newNoteBtn = $('#newNoteBtn');
const titleInput = $('#titleInput');
const contentArea = $('#contentArea');
const deleteBtn = $('#deleteBtn');
const savedIndicator = $('#savedIndicator');
const searchInput = $('#searchInput');
const darkToggle = $('#darkToggle');
const exportBtn = $('#exportBtn');
const importInput = $('#importInput');
const toastEl = $('#toast');

// State
let notes = {}; // { id: {id, title, content, updatedAt} }
let activeNoteId = null;
let autosaveTimer = null;
const AUTOSAVE_DEBOUNCE = 600; // ms

// Storage keys
const NOTES_KEY = 'quickNotesPro_notes';
const THEME_KEY = 'quickNotesPro_theme'; // 'dark' | 'light'

// Utility - show toast
function showToast(msg, time = 1400) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  setTimeout(()=> toastEl.classList.remove('show'), time);
}

// CRUD + Storage
function saveToStorage() {
  chrome.storage.sync.set({
    [NOTES_KEY]: notes
  }, () => {
    savedIndicator.textContent = 'Saved';
    setTimeout(()=> savedIndicator.textContent = '', 900);
  });
}

function loadFromStorage(callback) {
  chrome.storage.sync.get([NOTES_KEY, THEME_KEY], result => {
    notes = result[NOTES_KEY] || {};
    const theme = result[THEME_KEY] || 'light';
    applyTheme(theme);
    renderNotesList();
    if (callback) callback();
  });
}

// Create new note
function createNote() {
  const id = 'n_' + Date.now();
  const newNote = {
    id,
    title: 'Untitled',
    content: '',
    updatedAt: Date.now()
  };
  notes[id] = newNote;
  activeNoteId = id;
  saveToStorage();
  renderNotesList();
  populateEditor(newNote);
  showToast('New note');
}

// Update active note (from editor)
function updateActiveNote(fromEditor = true) {
  if (!activeNoteId) return;
  const note = notes[activeNoteId];
  if (!note) return;

  const newTitle = titleInput.value.trim() || 'Untitled';
  const newContent = contentArea.value;

  note.title = newTitle;
  note.content = newContent;
  note.updatedAt = Date.now();

  notes[activeNoteId] = note;
  renderNotesList();
  if (fromEditor) {
    // debounce saving
    savedIndicator.textContent = 'Saving...';
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      saveToStorage();
    }, AUTOSAVE_DEBOUNCE);
  } else {
    saveToStorage();
  }
}

// Delete note
function deleteActiveNote() {
  if (!activeNoteId) return;
  if (!confirm('Delete this note?')) return;
  delete notes[activeNoteId];
  activeNoteId = null;
  saveToStorage();
  renderNotesList();
  clearEditor();
  showToast('Deleted');
}

// Render list with search filter
function renderNotesList(filter = '') {
  const items = Object.values(notes)
    .sort((a,b) => b.updatedAt - a.updatedAt)
    .filter(n => {
      const q = filter.toLowerCase();
      if (!q) return true;
      return (n.title && n.title.toLowerCase().includes(q)) ||
             (n.content && n.content.toLowerCase().includes(q));
    });

  notesListEl.innerHTML = items.map(n => {
    const snippet = (n.content || '').replace(/\n/g,' ').slice(0,80);
    const activeClass = (n.id === activeNoteId) ? 'note-active' : '';
    return `
      <div class="note-item" data-id="${n.id}">
        <div class="note-title">${escapeHTML(n.title)}</div>
        <div class="note-snippet">${escapeHTML(snippet)}</div>
      </div>
    `;
  }).join('');

  // attach click handlers
  Array.from(notesListEl.querySelectorAll('.note-item')).forEach(el => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-id');
      openNoteById(id);
    });
  });
}

// Open note
function openNoteById(id) {
  if (!notes[id]) return;
  activeNoteId = id;
  populateEditor(notes[id]);
  highlightActiveInList();
}

// Populate editor fields
function populateEditor(note) {
  titleInput.value = note.title || '';
  contentArea.value = note.content || '';
  savedIndicator.textContent = '';
  // focus content area
  contentArea.focus();
}

// Clear editor
function clearEditor() {
  titleInput.value = '';
  contentArea.value = '';
  savedIndicator.textContent = '';
}

// Highlight active in list (basic visual by scrolling)
function highlightActiveInList() {
  Array.from(notesListEl.querySelectorAll('.note-item')).forEach(el => {
    el.style.background = el.getAttribute('data-id') === activeNoteId ? 'rgba(0,0,0,0.06)' : 'transparent';
  });
}

// Export notes as JSON file
function exportNotes() {
  const data = {
    exportedAt: Date.now(),
    notes
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `quick-notes-pro-export-${new Date().toISOString().slice(0,19).replace(/[:T]/g,'-')}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Exported');
}

// Import from file input
function importNotesFromFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const data = JSON.parse(e.target.result);
      if (!data || !data.notes) {
        alert('Invalid import file');
        return;
      }
      // Merge imported notes (avoid overwriting existing ids)
      const imported = data.notes;
      const conflicts = [];
      Object.values(imported).forEach(n => {
        if (!n.id) {
          n.id = 'n_' + Date.now() + '_' + Math.floor(Math.random()*1000);
        }
        // if id exists, give new id
        if (notes[n.id]) {
          const newId = 'n_' + Date.now() + '_' + Math.floor(Math.random()*1000);
          n.id = newId;
          conflicts.push(newId);
        }
        notes[n.id] = n;
      });
      saveToStorage();
      renderNotesList();
      showToast('Import successful');
    } catch (err) {
      console.error(err);
      alert('Failed to import JSON. Make sure it is an exported file.');
    }
  };
  reader.readAsText(file);
}

// Theme
function applyTheme(theme) {
  if (theme === 'dark') {
    document.body.classList.add('dark');
    darkToggle.checked = true;
  } else {
    document.body.classList.remove('dark');
    darkToggle.checked = false;
  }
  chrome.storage.sync.set({ [THEME_KEY]: theme });
}

// Load listeners
function attachListeners() {
  newNoteBtn.addEventListener('click', createNote);

  deleteBtn.addEventListener('click', deleteActiveNote);

  titleInput.addEventListener('input', () => {
    updateActiveNote(true);
  });

  contentArea.addEventListener('input', () => {
    updateActiveNote(true);
  });

  searchInput.addEventListener('input', e => {
    renderNotesList(e.target.value || '');
  });

  darkToggle.addEventListener('change', e => {
    applyTheme(e.target.checked ? 'dark' : 'light');
  });

  exportBtn.addEventListener('click', exportNotes);

  importInput.addEventListener('change', e => {
    const file = e.target.files[0];
    importNotesFromFile(file);
    // clear file input
    e.target.value = '';
  });

  // keyboard shortcuts (create new note with ctrl+N)
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      createNote();
    }
  });
}

// Initialize: load storage then attach listeners
function init() {
  attachListeners();
  loadFromStorage(() => {
    // if no notes, create one
    if (!Object.keys(notes).length) {
      createNote();
    } else {
      // open most recently updated
      const mostRecent = Object.values(notes).sort((a,b) => b.updatedAt - a.updatedAt)[0];
      if (mostRecent) {
        openNoteById(mostRecent.id);
      }
    }
  });
}

// Run
init();
