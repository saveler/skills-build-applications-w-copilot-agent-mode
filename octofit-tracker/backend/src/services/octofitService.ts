import mongoose from 'mongoose';
import { Activity, Team, User, Workout } from '../models/index.js';

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export async function listActivities() {
  return Activity.find().lean();
}

export async function createActivity(input: unknown) {
  if (!isRecord(input)) throw httpError(400, 'Activity data is required');
  const { userId, teamId, type, minutes } = input;
  if (
    typeof userId !== 'string' ||
    typeof teamId !== 'string' ||
    typeof type !== 'string' ||
    type.trim() === '' ||
    typeof minutes !== 'number' ||
    !Number.isFinite(minutes) ||
    minutes < 1
  ) {
    throw httpError(400, 'Valid userId, teamId, type, and minutes are required');
  }
  if (!mongoose.Types.ObjectId.isValid(userId) || !mongoose.Types.ObjectId.isValid(teamId)) {
    throw httpError(400, 'Invalid user or team id');
  }
  const [user, team] = await Promise.all([
    User.findById(userId).lean(),
    Team.findById(teamId).lean(),
  ]);
  if (!user) throw httpError(404, 'User not found');
  if (!team) throw httpError(404, 'Team not found');
  return Activity.create({
    user: user._id,
    team: team._id,
    type: type.trim(),
    minutes,
    points: minutes,
    occurredAt: new Date(),
  });
}

export async function listTeams() {
  return Team.find().lean();
}

export async function createTeam(input: unknown) {
  if (!isRecord(input) || typeof input.name !== 'string' || input.name.trim() === '') {
    throw httpError(400, 'Team name is required');
  }
  if (typeof input.mascot !== 'string' || input.mascot.trim() === '') {
    throw httpError(400, 'Team mascot is required');
  }
  const members = Array.isArray(input.members)
    ? input.members.filter((member): member is string =>
        typeof member === 'string' && mongoose.Types.ObjectId.isValid(member),
      )
    : [];
  for (const memberId of members) {
    if (!(await User.exists({ _id: memberId }))) throw httpError(404, 'Team member not found');
  }
  return Team.create({
    name: input.name.trim(),
    mascot: input.mascot.trim(),
    members,
  });
}

export async function getLeaderboard() {
  const teams = await Team.find().lean();
  const totals = await Activity.aggregate([
    { $group: { _id: '$team', totalPoints: { $sum: '$points' } } },
  ]);
  const totalsByTeam = new Map(totals.map((entry) => [entry._id.toString(), entry.totalPoints]));
  return teams
    .map((team) => ({
      teamName: team.name,
      totalPoints: totalsByTeam.get(team._id.toString()) ?? 0,
    }))
    .sort((a, b) => b.totalPoints - a.totalPoints || a.teamName.localeCompare(b.teamName))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export async function suggestWorkouts(userEmail: string) {
  const user = await User.findOne({ email: userEmail.toLowerCase().trim() }).lean();
  if (!user) throw httpError(404, 'User not found');
  const recentActivities = await Activity.find({ user: user._id })
    .sort({ occurredAt: -1 })
    .limit(5)
    .lean();
  const recentType = recentActivities[0]?.type?.toLowerCase();
  const focus = recentType === 'run' || recentType === 'cycle'
    ? 'endurance'
    : recentType === 'strength'
      ? 'strength'
      : user.fitnessGoal;
  const workout = await Workout.findOne({ focus }).lean()
    ?? await Workout.findOne().lean();
  if (!workout) return [];
  const reason = recentType
    ? `Recommended for ${recentType} activity and your ${focus} focus.`
    : `Recommended for your ${focus} fitness goal.`;
  return [{ ...workout, reason }];
}

export { User };
