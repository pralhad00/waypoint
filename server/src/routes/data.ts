import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type {
  AppData,
  Course,
  MustKnowItem,
  OptionalTask,
  Topic,
  TopicTask,
} from '../../../shared/types';
import type { DatabaseManager } from '../db/manager';
import type { Database, TopicPatch } from '../db/types';
import { HttpError, parseBody } from '../http';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a YYYY-MM-DD date');

const mustKnowInput = z.object({
  id: z.string().min(1).optional(),
  text: z.string().min(1),
  needsReview: z.boolean().default(false),
});

const mustKnowPatch = z.object({
  text: z.string().min(1).optional(),
  needsReview: z.boolean().optional(),
});

const taskInput = z.object({
  id: z.string().min(1).optional(),
  text: z.string().min(1),
  estimatedMinutes: z.number().finite().positive().default(30),
  completedAt: z.string().nullable().default(null),
});

const taskPatch = z.object({
  text: z.string().min(1).optional(),
  estimatedMinutes: z.number().finite().positive().optional(),
  completedAt: z.string().nullable().optional(),
});

const aiInput = z.object({
  status: z.enum(['pending', 'loading', 'done', 'failed']),
  error: z.string().optional(),
});

const topicInput = z.object({
  id: z.string().min(1).optional(),
  videoId: z.string().nullable().default(null),
  originalTitle: z.string().min(1),
  title: z.string().min(1),
  description: z.string().default(''),
  durationSeconds: z.number().finite().min(0).default(0),
  completedAt: z.string().nullable().default(null),
  notTodayDate: isoDate.nullable().default(null),
  mustKnow: z.array(mustKnowInput).default([]),
  ai: aiInput.default({ status: 'pending' }),
  tasks: z.array(taskInput).default([]),
});

const topicPatch = z.object({
  videoId: z.string().nullable().optional(),
  originalTitle: z.string().min(1).optional(),
  title: z.string().min(1).optional(),
  description: z.string().optional(),
  durationSeconds: z.number().finite().min(0).optional(),
  completedAt: z.string().nullable().optional(),
  notTodayDate: isoDate.nullable().optional(),
  mustKnow: z.array(mustKnowInput).optional(),
  ai: aiInput.optional(),
  tasks: z.array(taskInput).optional(),
});

const courseInput = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1),
  playlistId: z.string().nullable().default(null),
  playlistUrl: z.string().nullable().default(null),
  order: z.number().int().min(0).optional(),
  startDate: isoDate,
  deadline: isoDate,
  topics: z.array(topicInput).default([]),
});

const coursePatch = z.object({
  name: z.string().min(1).optional(),
  playlistId: z.string().nullable().optional(),
  playlistUrl: z.string().nullable().optional(),
  order: z.number().int().min(0).optional(),
  startDate: isoDate.optional(),
  deadline: isoDate.optional(),
});

const settingsPatch = z.object({
  dailyGoalHours: z.number().finite().positive().optional(),
  overallDeadline: isoDate.nullable().optional(),
  studyMultiplier: z.number().finite().positive().optional(),
});

const optionalTaskInput = z.object({
  id: z.string().min(1).optional(),
  text: z.string().min(1),
  estimatedMinutes: z.number().finite().positive().nullable().optional(),
  done: z.boolean().default(false),
});

const optionalTaskPatch = z.object({
  text: z.string().min(1).optional(),
  estimatedMinutes: z.number().finite().positive().optional(),
  done: z.boolean().optional(),
});

const backupSchema = z.object({
  version: z.literal(1),
  settings: z.object({
    dailyGoalHours: z.number().finite().positive(),
    overallDeadline: isoDate.nullable(),
    studyMultiplier: z.number().finite().positive(),
  }),
  courses: z.array(courseInput).default([]),
  optionalTasks: z.array(optionalTaskInput).default([]),
});

type MustKnowParsed = z.infer<typeof mustKnowInput>;
type TaskParsed = z.infer<typeof taskInput>;
type TopicParsed = z.infer<typeof topicInput>;
type CourseParsed = z.infer<typeof courseInput>;
type OptionalTaskParsed = z.infer<typeof optionalTaskInput>;

function toMustKnowList(items: MustKnowParsed[]): MustKnowItem[] {
  return items.map((item) => ({
    id: item.id ?? randomUUID(),
    text: item.text,
    needsReview: item.needsReview,
  }));
}

function toTaskList(items: TaskParsed[]): TopicTask[] {
  return items.map((task) => ({
    id: task.id ?? randomUUID(),
    text: task.text,
    estimatedMinutes: task.estimatedMinutes,
    completedAt: task.completedAt,
  }));
}

function toTopic(parsed: TopicParsed, fixedId?: string): Topic {
  const ai = parsed.ai.status === 'loading' ? { status: 'pending' as const } : parsed.ai;
  return {
    id: fixedId ?? parsed.id ?? randomUUID(),
    videoId: parsed.videoId,
    originalTitle: parsed.originalTitle,
    title: parsed.title,
    description: parsed.description,
    durationSeconds: parsed.durationSeconds,
    completedAt: parsed.completedAt,
    notTodayDate: parsed.notTodayDate,
    mustKnow: toMustKnowList(parsed.mustKnow),
    ai,
    tasks: toTaskList(parsed.tasks),
  };
}

function toCourse(parsed: CourseParsed, order: number): Course {
  return {
    id: parsed.id ?? randomUUID(),
    name: parsed.name,
    playlistId: parsed.playlistId,
    playlistUrl: parsed.playlistUrl,
    order,
    startDate: parsed.startDate,
    deadline: parsed.deadline,
    topics: parsed.topics.map((topic) => toTopic(topic)),
  };
}

function toOptionalTask(parsed: OptionalTaskParsed): OptionalTask {
  return {
    id: parsed.id ?? randomUUID(),
    text: parsed.text,
    ...(typeof parsed.estimatedMinutes === 'number' ? { estimatedMinutes: parsed.estimatedMinutes } : {}),
    done: parsed.done,
  };
}

async function findTopic(db: Database, topicId: string): Promise<Topic> {
  const state = await db.getState();
  for (const course of state.courses) {
    const topic = course.topics.find((t) => t.id === topicId);
    if (topic) return topic;
  }
  throw new HttpError(404, 'Topic not found');
}

async function mutateTopic(
  db: Database,
  topicId: string,
  mutate: (topic: Topic) => TopicPatch
): Promise<Topic> {
  const current = await findTopic(db, topicId);
  const updated = await db.updateTopic(topicId, mutate(current));
  if (!updated) throw new HttpError(404, 'Topic not found');
  return updated;
}

export function createDataRouter(manager: DatabaseManager): Router {
  const router = Router();

  // --- State + settings ---

  router.get('/state', async (_req, res) => {
    const db = await manager.get();
    res.json(await db.getState());
  });

  router.put('/settings', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(settingsPatch, req.body);
    res.json(await db.updateSettings(body));
  });

  // --- Courses ---

  router.post('/courses', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(courseInput, req.body);
    const state = await db.getState();
    const course = toCourse(body, body.order ?? state.courses.length);
    await db.insertCourse(course);
    res.status(201).json(course);
  });

  router.post('/courses/reorder', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(z.object({ ids: z.array(z.string().min(1)) }), req.body);
    await db.reorderCourses(body.ids);
    res.json({ ok: true });
  });

  router.patch('/courses/:id', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(coursePatch, req.body);
    const updated = await db.updateCourse(req.params.id, body);
    if (!updated) throw new HttpError(404, 'Course not found');
    res.json(updated);
  });

  router.delete('/courses/:id', async (req, res) => {
    const db = await manager.get();
    await db.deleteCourse(req.params.id);
    res.json({ ok: true });
  });

  // --- Topics ---

  router.post('/courses/:id/topics', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(topicInput, req.body);
    const state = await db.getState();
    if (!state.courses.some((c) => c.id === req.params.id)) {
      throw new HttpError(404, 'Course not found');
    }
    const topic = toTopic(body);
    await db.insertTopic(req.params.id, topic);
    res.status(201).json(topic);
  });

  router.patch('/topics/:id', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(topicPatch, req.body);
    const patch: TopicPatch = {
      ...body,
      mustKnow: body.mustKnow ? toMustKnowList(body.mustKnow) : undefined,
      tasks: body.tasks ? toTaskList(body.tasks) : undefined,
    };
    const updated = await db.updateTopic(req.params.id, patch);
    if (!updated) throw new HttpError(404, 'Topic not found');
    res.json(updated);
  });

  router.delete('/topics/:id', async (req, res) => {
    const db = await manager.get();
    await db.deleteTopic(req.params.id);
    res.json({ ok: true });
  });

  router.post('/topics/:id/complete', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(z.object({ completedAt: z.string().min(1).optional() }), req.body ?? {});
    const topic = await mutateTopic(db, req.params.id, () => ({
      completedAt: body.completedAt ?? new Date().toISOString(),
    }));
    res.json(topic);
  });

  router.post('/topics/:id/uncomplete', async (req, res) => {
    const db = await manager.get();
    res.json(await mutateTopic(db, req.params.id, () => ({ completedAt: null })));
  });

  router.post('/topics/:id/not-today', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(z.object({ date: isoDate.nullable() }), req.body ?? {});
    res.json(await mutateTopic(db, req.params.id, () => ({ notTodayDate: body.date })));
  });

  // --- Must-know items ---

  router.post('/topics/:id/must-know', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(mustKnowInput, req.body);
    const item: MustKnowItem = {
      id: body.id ?? randomUUID(),
      text: body.text,
      needsReview: body.needsReview,
    };
    const topic = await mutateTopic(db, req.params.id, (t) => ({
      mustKnow: [...t.mustKnow, item],
    }));
    res.status(201).json(topic);
  });

  router.patch('/topics/:id/must-know/:itemId', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(mustKnowPatch, req.body);
    const topic = await mutateTopic(db, req.params.id, (t) => {
      if (!t.mustKnow.some((i) => i.id === req.params.itemId)) {
        throw new HttpError(404, 'Must-know item not found');
      }
      return {
        mustKnow: t.mustKnow.map((i) => (i.id === req.params.itemId ? { ...i, ...body } : i)),
      };
    });
    res.json(topic);
  });

  router.delete('/topics/:id/must-know/:itemId', async (req, res) => {
    const db = await manager.get();
    const topic = await mutateTopic(db, req.params.id, (t) => {
      if (!t.mustKnow.some((i) => i.id === req.params.itemId)) {
        throw new HttpError(404, 'Must-know item not found');
      }
      return { mustKnow: t.mustKnow.filter((i) => i.id !== req.params.itemId) };
    });
    res.json(topic);
  });

  router.post('/topics/:id/must-know/:itemId/review', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(z.object({ needsReview: z.boolean().optional() }), req.body ?? {});
    const topic = await mutateTopic(db, req.params.id, (t) => {
      const item = t.mustKnow.find((i) => i.id === req.params.itemId);
      if (!item) throw new HttpError(404, 'Must-know item not found');
      const needsReview = body.needsReview ?? !item.needsReview;
      return {
        mustKnow: t.mustKnow.map((i) => (i.id === item.id ? { ...i, needsReview } : i)),
      };
    });
    res.json(topic);
  });

  // --- Topic tasks ---

  router.post('/topics/:id/tasks', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(taskInput, req.body);
    const task: TopicTask = {
      id: body.id ?? randomUUID(),
      text: body.text,
      estimatedMinutes: body.estimatedMinutes,
      completedAt: body.completedAt,
    };
    const topic = await mutateTopic(db, req.params.id, (t) => ({ tasks: [...t.tasks, task] }));
    res.status(201).json(topic);
  });

  router.patch('/topics/:id/tasks/:taskId', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(taskPatch, req.body);
    const topic = await mutateTopic(db, req.params.id, (t) => {
      if (!t.tasks.some((task) => task.id === req.params.taskId)) {
        throw new HttpError(404, 'Task not found');
      }
      return {
        tasks: t.tasks.map((task) => (task.id === req.params.taskId ? { ...task, ...body } : task)),
      };
    });
    res.json(topic);
  });

  router.delete('/topics/:id/tasks/:taskId', async (req, res) => {
    const db = await manager.get();
    const topic = await mutateTopic(db, req.params.id, (t) => {
      if (!t.tasks.some((task) => task.id === req.params.taskId)) {
        throw new HttpError(404, 'Task not found');
      }
      return { tasks: t.tasks.filter((task) => task.id !== req.params.taskId) };
    });
    res.json(topic);
  });

  router.post('/topics/:id/tasks/:taskId/complete', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(z.object({ completedAt: z.string().min(1).optional() }), req.body ?? {});
    const topic = await mutateTopic(db, req.params.id, (t) => {
      if (!t.tasks.some((task) => task.id === req.params.taskId)) {
        throw new HttpError(404, 'Task not found');
      }
      const completedAt = body.completedAt ?? new Date().toISOString();
      return {
        tasks: t.tasks.map((task) => (task.id === req.params.taskId ? { ...task, completedAt } : task)),
      };
    });
    res.json(topic);
  });

  router.post('/topics/:id/tasks/:taskId/uncomplete', async (req, res) => {
    const db = await manager.get();
    const topic = await mutateTopic(db, req.params.id, (t) => {
      if (!t.tasks.some((task) => task.id === req.params.taskId)) {
        throw new HttpError(404, 'Task not found');
      }
      return {
        tasks: t.tasks.map((task) =>
          task.id === req.params.taskId ? { ...task, completedAt: null } : task
        ),
      };
    });
    res.json(topic);
  });

  // --- Optional tasks ---

  router.post('/optional-tasks', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(optionalTaskInput, req.body);
    const task = toOptionalTask(body);
    await db.insertOptionalTask(task);
    res.status(201).json(task);
  });

  router.patch('/optional-tasks/:id', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(optionalTaskPatch, req.body);
    const updated = await db.updateOptionalTask(req.params.id, body);
    if (!updated) throw new HttpError(404, 'Optional task not found');
    res.json(updated);
  });

  router.delete('/optional-tasks/:id', async (req, res) => {
    const db = await manager.get();
    await db.deleteOptionalTask(req.params.id);
    res.json({ ok: true });
  });

  // --- Backup ---

  router.get('/backup/export', async (_req, res) => {
    const db = await manager.get();
    res.json(await db.getState());
  });

  router.post('/backup/import', async (req, res) => {
    const db = await manager.get();
    const body = parseBody(backupSchema, req.body);
    const data: AppData = {
      version: 1,
      settings: body.settings,
      courses: body.courses.map((course, index) => toCourse(course, index)),
      optionalTasks: body.optionalTasks.map(toOptionalTask),
    };
    await db.replaceAll(data);
    res.json({ ok: true, state: data });
  });

  return router;
}
