import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import mongoose from "mongoose";
import { Event } from "./src/models/Event.js";
import { parseTelegramMessage } from "./src/services/geminiService.js";

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // Database Connection
  const MONGODB_URI = process.env.MONGODB_URI;
  let dbConnected = false;

  if (MONGODB_URI) {
    try {
      await mongoose.connect(MONGODB_URI);
      console.log("✅ Connected to MongoDB");
      dbConnected = true;
    } catch (err: any) {
      if (err.name === 'MongooseServerSelectionError') {
        console.error("❌ MongoDB connection error: Your database is blocking the connection.");
        console.error("👉 FIX: Go to MongoDB Atlas > Security > Network Access > Add IP Address > 'Allow Access From Anywhere' (0.0.0.0/0)");
      } else {
        console.error("❌ MongoDB connection error:", err);
      }
    }
  } else {
    console.log("⚠️ No MONGODB_URI provided. Running in Mock/Demo mode.");
  }

  // Mock Database (Fallback)
  let mockEvents = [
    { id: 1, title: "CS101 Midterm", date: "2026-03-20T10:00:00Z", type: "exam", tags: ["predicted"] },
    { id: 2, title: "Math Assignment 3", date: "2026-03-18T23:59:00Z", type: "assignment", tags: [] }
  ];

  // API Routes
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", dbConnected });
  });

  app.get("/api/events", async (req, res) => {
    if (dbConnected) {
      try {
        const events = await Event.find().sort({ date: 1 });
        // Map _id to id for frontend compatibility
        const formattedEvents = events.map(e => ({
          id: e._id.toString(),
          title: e.title,
          date: e.date,
          type: e.type,
          tags: e.tags
        }));
        return res.json(formattedEvents);
      } catch (err) {
        console.error("Error fetching events:", err);
        return res.status(500).json({ error: "Failed to fetch events" });
      }
    } else {
      return res.json(mockEvents);
    }
  });

  // Telegram Webhook Endpoint
  app.post("/api/telegram/webhook", async (req, res) => {
    const { message } = req.body;
    
    // --- REAL MODE (MongoDB + Gemini) ---
    if (dbConnected && process.env.GEMINI_API_KEY) {
      try {
        const aiParsedData = await parseTelegramMessage(message);
        
        if (aiParsedData && aiParsedData.isDeadline) {
          if (aiParsedData.isUpdate) {
            // Update Sentinel: Find existing event by title similarity (simplified here)
            // In a real app, you'd use vector search or regex. Here we do a basic regex search.
            const existingEvent = await Event.findOne({ title: { $regex: new RegExp(aiParsedData.title.split(' ')[0], 'i') } });
            
            if (existingEvent) {
              existingEvent.date = new Date(aiParsedData.date);
              if (!existingEvent.tags.includes("updated")) existingEvent.tags.push("updated");
              await existingEvent.save();
            } else {
              // Create new if not found
              const newEvent = new Event({
                title: aiParsedData.title,
                date: new Date(aiParsedData.date),
                type: aiParsedData.type || "assignment",
                tags: aiParsedData.tags || ["new"],
                originalMessage: message
              });
              await newEvent.save();
            }
          } else {
            // Create new event
            const newEvent = new Event({
              title: aiParsedData.title,
              date: new Date(aiParsedData.date),
              type: aiParsedData.type || "assignment",
              tags: aiParsedData.tags || ["new"],
              originalMessage: message
            });
            await newEvent.save();
          }
        }
        
        // Fetch updated list to return to frontend
        const events = await Event.find().sort({ date: 1 });
        const formattedEvents = events.map(e => ({
          id: e._id.toString(),
          title: e.title,
          date: e.date,
          type: e.type,
          tags: e.tags
        }));
        return res.json({ success: true, events: formattedEvents, aiParsedData });

      } catch (err) {
        console.error("Error processing real webhook:", err);
        return res.status(500).json({ error: "Failed to process message" });
      }
    } 
    
    // --- MOCK MODE (Fallback for Demo) ---
    else {
      let newEvent = null;
      if (message.toLowerCase().includes("deadline extended")) {
        mockEvents = mockEvents.map(e => 
          e.title === "Math Assignment 3" 
            ? { ...e, date: "2026-03-28T23:59:00Z", tags: ["updated"] } 
            : e
        );
      } else if (message.toLowerCase().includes("missed")) {
        newEvent = { id: Date.now(), title: "Physics Lab Report", date: "2026-03-15T12:00:00Z", type: "assignment", tags: ["recovered"] };
        mockEvents.push(newEvent);
      } else if (message.toLowerCase().includes("conflict")) {
        mockEvents = mockEvents.map(e => 
          e.title === "CS101 Midterm" 
            ? { ...e, date: "2026-03-21T14:00:00Z", tags: ["optimized"] } 
            : e
        );
      } else {
        newEvent = { id: Date.now(), title: "New Group Project", date: "2026-04-01T17:00:00Z", type: "assignment", tags: ["new"] };
        mockEvents.push(newEvent);
      }
      return res.json({ success: true, events: mockEvents });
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
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
