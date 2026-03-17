# Bulld CampusFlow - Full Stack Project Plan

## 1. Architecture & Tech Stack

**Frontend:** React (Vite), Tailwind CSS, Framer Motion, GSAP, Lucide React
**Backend:** Node.js, Express, TypeScript
**Database:** MongoDB (Mongoose)
**Workflow / Automation:** n8n
**AI Parsing:** Gemini 1.5 Pro (via `@google/genai`)
**Integrations:** Telegram Bot API, Google Calendar API

---

## 2. Detailed File Structure

```text
/bulld-campusflow
âââ /client                 # React Frontend
â   âââ /src
â   â   âââ /components     # UI Components (Dashboard, EventCard, TelegramFeed)
â   â   âââ /hooks          # Custom hooks (useEvents, useTelegram)
â   â   âââ /lib            # Utilities (cn, date formatters)
â   â   âââ App.tsx         # Main Dashboard Layout
â   â   âââ main.tsx        # Entry point
â   âââ package.json
âââ /server                 # Node.js Backend
â   âââ /src
â   â   âââ /controllers    # Telegram webhook, Events API
â   â   âââ /models         # MongoDB Schemas (Event, User, Group)
â   â   âââ /services       # AI Parsing (Gemini), Google Calendar API
â   â   âââ /routes         # Express routes
â   â   âââ server.ts       # Express app setup
â   âââ package.json
âââ /n8n                    # n8n Workflow Definitions
â   âââ workflows.json      # Exported n8n JSON
âââ docker-compose.yml      # For local dev (MongoDB, n8n)
```

---

## 3. Database Schema (MongoDB)

### `User` Collection
```json
{
  "_id": "ObjectId",
  "telegramId": "String",
  "googleCalendarToken": "String",
  "preferences": {
    "reminders": "Boolean"
  }
}
```

### `Event` Collection
```json
{
  "_id": "ObjectId",
  "title": "String",
  "date": "Date",
  "type": "Enum (exam, assignment, quiz, project)",
  "groupId": "String",
  "originalMessageId": "String",
  "tags": ["Array of Strings (predicted, updated, recovered)"],
  "status": "Enum (active, completed, conflicted)",
  "googleCalendarEventId": "String"
}
```

---

## 4. Telegram Bot Parsing Logic (Node.js + Gemini)

```typescript
import { GoogleGenAI, Type } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export async function parseTelegramMessage(messageText: string) {
  const response = await ai.models.generateContent({
    model: "gemini-3.1-pro-preview",
    contents: `Extract deadline information from this student group chat message: "${messageText}"`,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          isDeadline: { type: Type.BOOLEAN },
          title: { type: Type.STRING },
          date: { type: Type.STRING, description: "ISO 8601 format" },
          type: { type: Type.STRING, description: "exam, assignment, quiz" },
          isUpdate: { type: Type.BOOLEAN, description: "True if this extends/changes an existing deadline" }
        },
        required: ["isDeadline"]
      }
    }
  });
  
  return JSON.parse(response.text);
}
```

---

## 5. n8n Workflow Automation Plan

1. **Telegram Trigger:** Webhook node listens for incoming messages from the Telegram Bot.
2. **Filter Node:** Ignores messages without keywords (deadline, due, exam, assignment, etc.) to save API costs.
3. **HTTP Request Node (AI Parsing):** Sends the message to the Node.js backend `/api/parse` endpoint (which uses Gemini).
4. **Switch Node (Action Routing):**
   - *If `isUpdate` == true:* Route to Update Sentinel logic (Find existing event in DB, update date, update Google Calendar).
   - *If `isDeadline` == true & `isUpdate` == false:* Route to Create Event logic (Insert to DB, create Google Calendar event).
5. **Google Calendar Node:** Creates or updates the event using the user's OAuth token.
6. **MongoDB Node:** Upserts the event record.
7. **Schedule Trigger (Reminders):** Runs daily at 8 AM. Queries MongoDB for events due in 24 hours. Sends Telegram message to user.

---

## 6. Demo Flow Sequence (For Judges)

1. **The Setup:** Show the empty dashboard.
2. **Retroactive History:** Click "Sync Past Messages". The dashboard populates with 2 missed assignments. Tags them as `[Recovered]`.
3. **Forward Anything:** Forward a voice note or screenshot to the Telegram bot. The dashboard instantly updates with the new event.
4. **Update Sentinel:** Type in Telegram: *"Guys, the math assignment is extended to Friday!"*. The dashboard animates the existing event card, changing the date and adding the `[Updated]` tag.
5. **Conflict Solver:** Add an exam that overlaps with another. The dashboard flags a `[Conflict]`. Click "Auto-Optimize" to see the schedule rearrange using the greedy algorithm.
