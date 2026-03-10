import express from "express";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbPath = path.join("/tmp", "flashcards.db");
console.log(`Initializing database at ${dbPath}`);
const db = new Database(dbPath);

// Initialize database
db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY,
    name TEXT,
    targetPercentage INTEGER
  );
  CREATE TABLE IF NOT EXISTS cards (
    id TEXT PRIMARY KEY,
    folderId TEXT,
    front TEXT,
    back TEXT,
    imageUrl TEXT,
    wrongCount INTEGER DEFAULT 0,
    FOREIGN KEY(folderId) REFERENCES folders(id) ON DELETE CASCADE
  );
`);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '10mb' }));

  // API Routes
  app.get("/api/folders", (req, res) => {
    try {
      const folders = db.prepare("SELECT * FROM folders").all();
      const result = folders.map((folder: any) => {
        // Only return card count for the main list to save bandwidth
        const countResult = db.prepare("SELECT COUNT(*) as count FROM cards WHERE folderId = ?").get(folder.id);
        return { ...folder, cards: [], cardCount: countResult.count };
      });
      console.log(`Returning ${result.length} folders (metadata only)`);
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  app.get("/api/folders/:id", (req, res) => {
    try {
      const folder = db.prepare("SELECT * FROM folders WHERE id = ?").get(req.params.id);
      if (!folder) {
        return res.status(404).json({ error: "Folder not found" });
      }
      const cards = db.prepare("SELECT * FROM cards WHERE folderId = ?").all(folder.id);
      console.log(`Returning folder ${req.params.id} with ${cards.length} cards`);
      res.json({ ...folder, cards });
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  app.post("/api/folders", (req, res) => {
    const folders = req.body;
    
    if (!Array.isArray(folders)) {
      console.error('Invalid folders data received. Type:', typeof folders);
      return res.status(400).json({ error: "Invalid data format: expected an array" });
    }
    
    console.log(`Syncing ${folders.length} folders...`);
    
    try {
      const syncTransaction = db.transaction((data) => {
        // Clear existing data
        db.prepare("DELETE FROM cards").run();
        db.prepare("DELETE FROM folders").run();

        const insertFolder = db.prepare("INSERT INTO folders (id, name, targetPercentage) VALUES (?, ?, ?)");
        const insertCard = db.prepare("INSERT INTO cards (id, folderId, front, back, imageUrl, wrongCount) VALUES (?, ?, ?, ?, ?, ?)");

        for (const folder of data) {
          if (!folder.id || !folder.name) {
            console.warn('Skipping invalid folder:', folder);
            continue;
          }
          
          insertFolder.run(folder.id, folder.name, folder.targetPercentage || 80);
          
          if (folder.cards && Array.isArray(folder.cards)) {
            for (const card of folder.cards) {
              if (!card.id) continue;
              insertCard.run(
                card.id, 
                folder.id, 
                card.front || '', 
                card.back || '', 
                card.imageUrl || null, 
                card.wrongCount || 0
              );
            }
          }
        }
      });

      syncTransaction(folders);
      console.log('Sync completed successfully');
      res.json({ success: true });
    } catch (error) {
      console.error('DATABASE SYNC ERROR:', error);
      res.status(500).json({ 
        error: "Database sync failed", 
        details: (error as Error).message 
      });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
