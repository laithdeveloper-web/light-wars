import { createRequire } from "node:module";
import { isIP } from "node:net";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { createServer } from "node:http";
// \0rolldown/runtime.js
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esmMin = (fn, res, err) => () => {
	if (err) throw err[0];
	try {
		return fn && (res = fn(fn = 0)), res;
	} catch (e) {
		throw err = [e], e;
	}
};
var __commonJSMin = (cb, mod) => () => (mod || (cb((mod = { exports: {} }).exports, mod, mod.exports), cb = null), mod.exports);
var __exportAll = (all, flags) => {
	let target = Object.setPrototypeOf({}, null);
	for (var name in all) __defProp(target, name, {
		get: all[name],
		enumerable: true
	});
	if (!(flags & 1)) __defProp(target, Symbol.toStringTag, { value: "Module" });
	return flags & 2 ? target : Object.preventExtensions(target);
};
var __copyProps = (to, from, except, desc) => {
	if (from && typeof from === "object" || typeof from === "function") {
		for (let key of __getOwnPropNames(from)) if (!__hasOwnProp.call(to, key) && key !== except) {
			desc = __getOwnPropDesc(from, key);
			__defProp(to, key, {
				get: desc && desc.get && !desc.configurable ? desc.get : () => from[key],
				enumerable: !desc || desc.enumerable
			});
		}
	}
	return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule || !__hasOwnProp.call(mod, "default") ? __defProp(target, "default", {
	value: mod,
	enumerable: true
}) : target, mod));
var __toCommonJS = (mod) => __hasOwnProp.call(mod, "module.exports") ? mod["module.exports"] : __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var __requireESM = /* @__PURE__ */ (() => {
	var cache = /* @__PURE__ */ new WeakMap();
	return (mod) => {
		var value = cache.get(mod);
		if (value) return value;
		value = __toCommonJS(mod);
		cache.set(mod, value);
		return value;
	};
})();
var __require = /* #__PURE__ */ (() => createRequire(import.meta.url))();
// src/utils/logger.ts
/** The only place allowed to touch `console`, so log output can later be routed elsewhere. */
function createLogger(scope) {
	const prefix = `[${scope}]`;
	return {
		debug: (message, ...details) => {},
		info: (message, ...details) => {
			console.info(prefix, message, ...details);
		},
		warn: (message, ...details) => {
			console.warn(prefix, message, ...details);
		},
		error: (message, ...details) => {
			console.error(prefix, message, ...details);
		}
	};
}
// server/Gate.ts
var GATE_LIMITS = {
	open: 32,
	burst: 60,
	rate: 1,
	strikes: 3,
	memory: 6e5,
	pause: 6e5
};
var PRUNE_INTERVAL = 6e4;
/**
* Limits what a single network address can do. `Conduct` judges one session, and would be of little use if
* whoever is thrown out could come straight back as someone new.
*/
var Gate = class {
	limits;
	visitors = /* @__PURE__ */ new Map();
	prunedAt = 0;
	constructor(limits = GATE_LIMITS) {
		this.limits = limits;
	}
	get size() {
		return this.visitors.size;
	}
	/** Whether another connection from there is welcome. Counts the attempt. */
	admit(address, now) {
		this.prune(now);
		const visitor = this.find(address, now);
		if (now < visitor.pausedUntil || visitor.open >= this.limits.open) return false;
		if (visitor.allowance < 1) return false;
		visitor.allowance--;
		return true;
	}
	enter(address, now) {
		this.find(address, now).open++;
	}
	/** @param strike Whether the player had to go, or left just before that. */
	leave(address, now, strike) {
		const visitor = this.find(address, now);
		visitor.open = Math.max(0, visitor.open - 1);
		if (!strike) return;
		if (now - visitor.strikeAt > this.limits.memory) visitor.strikes = 0;
		visitor.strikes++;
		visitor.strikeAt = now;
		if (visitor.strikes < this.limits.strikes) return;
		visitor.strikes = 0;
		visitor.pausedUntil = now + this.limits.pause;
	}
	find(address, now) {
		const known = this.visitors.get(address);
		if (known) {
			const gained = (now - known.seenAt) / 1e3 * this.limits.rate;
			known.allowance = Math.min(this.limits.burst, known.allowance + gained);
			known.seenAt = now;
			return known;
		}
		const visitor = {
			open: 0,
			allowance: this.limits.burst,
			seenAt: now,
			strikes: 0,
			strikeAt: now,
			pausedUntil: 0
		};
		this.visitors.set(address, visitor);
		return visitor;
	}
	/** Forgets those about whom there is nothing left to remember. */
	prune(now) {
		if (now - this.prunedAt < PRUNE_INTERVAL) return;
		this.prunedAt = now;
		const { burst, rate, memory } = this.limits;
		for (const [address, { open, seenAt, strikes, strikeAt, pausedUntil }] of this.visitors) {
			const rested = now - seenAt > burst / rate * 1e3;
			const clean = strikes === 0 || now - strikeAt > memory;
			if (open === 0 && rested && clean && now >= pausedUntil) this.visitors.delete(address);
		}
	}
};
/**
* Who is calling, as far as the network tells.
* @param forwarded The header `X-Forwarded-For`.
* @param proxies How many proxies of our own are in front of the server. Each adds the address it was called
*   from at the end. Whatever stands before those was written by the client, and may be a lie.
*/
function addressOf(socketAddress, forwarded, proxies) {
	const chain = (forwarded ?? "").split(",").map((entry) => entry.trim());
	const named = proxies > 0 ? chain[chain.length - proxies] : void 0;
	const plain = ((named !== void 0 && isIP(named) > 0 ? named : socketAddress) ?? "").replace(/^::ffff:(?=\d+\.)/i, "");
	return isIP(plain) === 6 ? networkOf(plain) : plain;
}
/** The first half of an IPv6 address. A single customer has all addresses that begin with it. */
function networkOf(address) {
	const [start = "", end] = (address.split("%")[0] ?? "").toLowerCase().split("::");
	const head = start === "" ? [] : start.split(":");
	const tail = end === void 0 || end === "" ? [] : end.split(":");
	const zeros = end === void 0 ? 0 : Math.max(0, 8 - head.length - tail.length);
	return `${[
		...head,
		...Array.from({ length: zeros }, () => "0"),
		...tail
	].slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}
// server/config.ts
/** Reads the settings, and refuses to start with any that would leave the server open to abuse. */
function readConfig(env) {
	const url = env["SUPABASE_URL"];
	const secretKey = env["SUPABASE_SECRET_KEY"];
	if (!url !== !secretKey) throw new Error("Accounts need both SUPABASE_URL and SUPABASE_SECRET_KEY");
	const isLive = env["NODE_ENV"] === "production" || url?.startsWith("https:") === true;
	if (url && !url.startsWith("https:") && env["NODE_ENV"] === "production") throw new Error("SUPABASE_URL must begin with https, or the secret key could be overheard");
	const origins = (env["ALLOWED_ORIGINS"] ?? "").split(",").map((origin) => origin.trim()).filter((origin) => origin !== "");
	const own = env["RENDER_EXTERNAL_URL"];
	if (own) origins.push(new URL(own).origin);
	if (isLive && origins.length === 0) throw new Error("ALLOWED_ORIGINS must name the pages that may connect");
	const target = readCount(env, "TEST_MATCH_TARGET");
	const minSeconds = readCount(env, "TEST_MIN_SECONDS");
	if (isLive && (target !== void 0 || minSeconds !== void 0)) throw new Error("TEST_MATCH_TARGET and TEST_MIN_SECONDS would make XP all too easy");
	return {
		port: readCount(env, "PORT") ?? 8787,
		allowedOrigins: origins.length > 0 ? origins : void 0,
		proxies: readCount(env, "TRUSTED_PROXIES") ?? 0,
		addressHeader: env["ADDRESS_HEADER"]?.toLowerCase(),
		site: env["SITE"],
		perAddress: readCount(env, "MAX_PER_ADDRESS") ?? GATE_LIMITS.open,
		database: url && secretKey ? {
			url,
			secretKey
		} : void 0,
		serverName: env["SERVER_NAME"] ?? "main",
		target,
		minSeconds
	};
}
function readCount(env, name) {
	const text = env[name];
	if (text === void 0 || text === "") return void 0;
	if (!/^\d{1,6}$/.test(text)) throw new Error(`${name} must be a whole number`);
	return Number(text);
}
// server/Database.ts
/** Milliseconds after which a request counts as lost. */
var TIMEOUT = 8e3;
/** The database has understood the request and refused it, so there is no point in asking again. */
var RefusedError = class extends Error {};
/** Requests to Supabase in the name of the server. The only holder of the secret key. */
var Database = class {
	#secretKey;
	url;
	constructor({ url, secretKey }) {
		this.url = url.replace(/\/+$/, "");
		this.#secretKey = secretKey;
	}
	/** @param token Of a player. Without it, the request is made in the name of the server. */
	send(method, path, { token, body } = {}) {
		return fetch(this.url + path, {
			method,
			headers: {
				apikey: this.#secretKey,
				Authorization: `Bearer ${token ?? this.#secretKey}`,
				"Content-Type": "application/json"
			},
			...body !== void 0 && { body: JSON.stringify(body) },
			signal: AbortSignal.timeout(TIMEOUT),
			redirect: "error"
		});
	}
	/** Rows for a query of PostgREST. */
	async read(path) {
		return readAnswer(await this.send("GET", path));
	}
	async call(name, args) {
		return readAnswer(await this.send("POST", `/rest/v1/rpc/${name}`, { body: args }));
	}
	async remove(path) {
		await readAnswer(await this.send("DELETE", path));
	}
};
async function readAnswer(response) {
	const text = await response.text();
	if (response.ok) return text === "" ? void 0 : JSON.parse(text);
	const message = `The database has answered ${response.status}: ${text.slice(0, 300)}`;
	throw response.status >= 400 && response.status < 500 && response.status !== 429 ? new RefusedError(message) : new Error(message);
}
// src/shared/player/profile.ts
var AvatarId = {
	Beacon: "AVATAR_BEACON",
	Prism: "AVATAR_PRISM",
	Orbit: "AVATAR_ORBIT",
	Bolt: "AVATAR_BOLT",
	Shield: "AVATAR_SHIELD",
	Comet: "AVATAR_COMET",
	Lattice: "AVATAR_LATTICE",
	Eclipse: "AVATAR_ECLIPSE"
};
var AVATAR_IDS = Object.values(AvatarId);
var USERNAME_LENGTH = {
	min: 3,
	max: 16
};
/** Plain letters, digits and underscores, so that no name merely looks like another one. */
function isUsername(input) {
	return /^[A-Za-z0-9_]+$/.test(input) && input.length >= USERNAME_LENGTH.min && input.length <= USERNAME_LENGTH.max;
}
/** An avatar that only a newer version knows becomes the first one. */
function parseAvatar(input) {
	return AVATAR_IDS.find((id) => id === input) ?? AvatarId.Beacon;
}
/** The first of the rows that the database has sent, or none for a player without a profile. */
function parseProfileRows(input) {
	const row = Array.isArray(input) ? input[0] : void 0;
	if (typeof row !== "object" || row === null || !("username" in row)) return void 0;
	const { username } = row;
	if (typeof username !== "string" || !isUsername(username)) return void 0;
	return {
		username,
		avatar: parseAvatar("avatar" in row ? row.avatar : void 0)
	};
}
// src/shared/progression/achievements.ts
var AchievementId = {
	FirstBlood: "FIRST_BLOOD",
	Sharpshooter: "SHARPSHOOTER",
	DroneHunter: "DRONE_HUNTER",
	BossSlayer: "BOSS_SLAYER",
	Untouchable: "UNTOUCHABLE",
	WinStreak: "WIN_STREAK"
};
var ACHIEVEMENT_IDS = Object.values(AchievementId);
var ACHIEVEMENTS = {
	[AchievementId.FirstBlood]: {
		name: "First Blood",
		description: "Take down your first opponent",
		xp: 50,
		modes: ["solo", "online"],
		conditions: [{
			career: "kills",
			atLeast: 1
		}]
	},
	[AchievementId.Sharpshooter]: {
		name: "Sharpshooter",
		description: "Hit with 75% of at least 40 shots in one match",
		xp: 150,
		modes: ["solo", "online"],
		conditions: [{
			match: "shots",
			atLeast: 40
		}, {
			match: "accuracy",
			atLeast: .75
		}]
	},
	[AchievementId.DroneHunter]: {
		name: "Drone Hunter",
		description: "Destroy 100 drones",
		xp: 200,
		modes: ["solo"],
		conditions: [{
			career: "drones",
			atLeast: 100
		}]
	},
	[AchievementId.BossSlayer]: {
		name: "Boss Slayer",
		description: "Defeat a boss",
		xp: 150,
		modes: ["solo"],
		conditions: [{
			career: "bosses",
			atLeast: 1
		}]
	},
	[AchievementId.Untouchable]: {
		name: "Untouchable",
		description: "Win a match without losing any health. The shield may be hit",
		xp: 300,
		modes: ["solo", "online"],
		conditions: [{
			match: "won",
			atLeast: 1
		}, {
			match: "healthLost",
			atMost: 0
		}]
	},
	[AchievementId.WinStreak]: {
		name: "Win Streak",
		description: "Win 3 matches in a row",
		xp: 200,
		modes: ["solo", "online"],
		conditions: [{
			career: "winStreak",
			atLeast: 3
		}]
	}
};
/** @param career Including this match. */
function isEarned({ conditions }, facts, career) {
	return conditions.every((condition) => {
		if ("career" in condition) return career[condition.career] >= condition.atLeast;
		const value = readStat(facts, condition.match);
		return "atLeast" in condition ? value >= condition.atLeast : value <= condition.atMost;
	});
}
function readStat(facts, stat) {
	switch (stat) {
		case "won": return facts.outcome === "won" ? 1 : 0;
		case "accuracy": return facts.shots > 0 ? facts.hits / facts.shots : 0;
		default: return facts[stat];
	}
}
// src/shared/progression/facts.ts
var NO_STATS = {
	matches: 0,
	wins: 0,
	losses: 0,
	kills: 0,
	assists: 0,
	deaths: 0,
	drones: 0,
	bosses: 0,
	waves: 0,
	shots: 0,
	hits: 0,
	winStreak: 0,
	score: 0
};
var CAREER_STATS = Object.keys(NO_STATS);
function addFacts(stats, facts) {
	const { outcome } = facts;
	return {
		matches: stats.matches + 1,
		wins: stats.wins + (outcome === "won" ? 1 : 0),
		losses: stats.losses + (outcome === "lost" ? 1 : 0),
		kills: stats.kills + facts.kills,
		assists: stats.assists + facts.assists,
		deaths: stats.deaths + facts.deaths,
		drones: stats.drones + facts.drones,
		bosses: stats.bosses + facts.bosses,
		waves: stats.waves + facts.waves,
		shots: stats.shots + facts.shots,
		hits: stats.hits + facts.hits,
		score: stats.score + facts.score,
		winStreak: outcome === "won" ? stats.winStreak + 1 : outcome === "lost" ? 0 : stats.winStreak
	};
}
// src/shared/power-ups/powerUps.ts
var PowerUpId = {
	HealthBoost: "HEALTH_BOOST",
	ShieldBoost: "SHIELD_BOOST",
	RapidFire: "RAPID_FIRE",
	DamageBoost: "DAMAGE_BOOST",
	InfiniteAmmo: "INFINITE_AMMO",
	Overcharge: "OVERCHARGE"
};
/** The order is part of the protocol. */
var POWER_UP_IDS = Object.values(PowerUpId);
var NOTHING = {
	health: 0,
	shield: 0,
	seconds: 0,
	damage: 1,
	fireRate: 1,
	freeShots: false
};
var POWER_UPS = {
	[PowerUpId.HealthBoost]: {
		...NOTHING,
		name: "Health Boost",
		description: "Brings back 40 health at once.",
		health: 40
	},
	[PowerUpId.ShieldBoost]: {
		...NOTHING,
		name: "Shield Boost",
		description: "Fills the shield at once.",
		shield: 50
	},
	[PowerUpId.RapidFire]: {
		...NOTHING,
		name: "Rapid Fire",
		description: "Fires 1.6 times as fast for 7 seconds.",
		seconds: 7,
		fireRate: 1.6
	},
	[PowerUpId.DamageBoost]: {
		...NOTHING,
		name: "Damage Boost",
		description: "Shots do 1.5 times the damage for 7 seconds.",
		seconds: 7,
		damage: 1.5
	},
	[PowerUpId.InfiniteAmmo]: {
		...NOTHING,
		name: "Infinite Ammo",
		description: "Fills the magazine, which then stays full for 8 seconds.",
		seconds: 8,
		freeShots: true
	},
	[PowerUpId.Overcharge]: {
		...NOTHING,
		name: "Overcharge",
		description: "More damage, a faster trigger and free shots, all for 4 seconds.",
		seconds: 4,
		damage: 1.3,
		fireRate: 1.3,
		freeShots: true
	}
};
/**
* Points of damage, dealt or taken, that earn one. Taken counts too, so that nobody falls far behind.
* Enemies have more to lose than players, so a solo match asks for more.
*/
var POWER_UP_PRICE = {
	solo: 300,
	online: 200
};
var IDLE = NOTHING;
/** Earns, holds and applies the power-ups of one player. The same alone and against others. */
var PowerUpSlot = class {
	price;
	next;
	/** Ready to be used. */
	held = null;
	/** The one that works right now. */
	active = null;
	points = 0;
	left = 0;
	/** @param next Which one the player gets. Asked only when one is due. */
	constructor(price, next) {
		this.price = price;
		this.next = next;
	}
	/** From 0 to 1, on the way to the next one. */
	get progress() {
		return this.points / this.price;
	}
	/** What applies to the weapon right now. */
	get boost() {
		return this.active ? POWER_UPS[this.active] : IDLE;
	}
	/** Holds one at a time, and earns nothing until it is used. */
	earn(points) {
		if (this.held) return;
		this.points += points;
		if (this.points < this.price) return;
		this.points = 0;
		this.held = this.next();
	}
	/** @returns The one that was used, if there was any. */
	use(vitals) {
		const { held } = this;
		if (!held) return null;
		this.held = null;
		const { health, shield, seconds } = POWER_UPS[held];
		vitals.heal(health);
		vitals.rechargeShield(shield);
		if (seconds > 0) {
			this.active = held;
			this.left = seconds;
		}
		return held;
	}
	update(step) {
		if (!this.active) return;
		this.left -= step;
		if (this.left <= 1e-9) this.active = null;
	}
	/** Ends what is active, but keeps what was earned. */
	endEffect() {
		this.active = null;
	}
};
// src/shared/weapons/weaponSpecs.ts
var WeaponId = {
	PulseBlaster: "PULSE_BLASTER",
	RapidLaser: "RAPID_LASER",
	PlasmaRifle: "PLASMA_RIFLE",
	HeavyCannon: "HEAVY_CANNON",
	BurstLaser: "BURST_LASER"
};
var WEAPON_IDS = Object.values(WeaponId);
var PROJECTILE_SPECS = {
	beam: { speed: void 0 },
	plasma: {
		speed: 16,
		splash: {
			radius: .8,
			share: .4
		}
	},
	shell: {
		speed: 24,
		splash: {
			radius: 1.4,
			share: .5
		}
	}
};
var WEAPON_SPECS = {
	[WeaponId.PulseBlaster]: {
		id: WeaponId.PulseBlaster,
		name: "Pulse Blaster",
		description: "Reliable at any range. One tap, one shot.",
		rarity: "COMMON",
		damage: 12,
		fireRate: 5,
		magazineSize: 12,
		energyCost: 1,
		reloadTime: 1.4,
		range: 30,
		accuracy: .95,
		recoil: .5,
		recoilRecovery: 1.5,
		projectileType: "beam",
		fire: { mode: "single" },
		reload: { mode: "swap" }
	},
	[WeaponId.RapidLaser]: {
		id: WeaponId.RapidLaser,
		name: "Rapid Laser",
		description: "Hold to keep firing. Recharges when you pause, but needs a full charge once empty.",
		rarity: "UNCOMMON",
		damage: 5,
		fireRate: 12,
		magazineSize: 40,
		energyCost: 1,
		reloadTime: 2.2,
		range: 18,
		accuracy: .88,
		recoil: .14,
		recoilRecovery: 2.5,
		projectileType: "beam",
		fire: { mode: "auto" },
		reload: {
			mode: "recharge",
			delay: 1.2
		}
	},
	[WeaponId.PlasmaRifle]: {
		id: WeaponId.PlasmaRifle,
		name: "Plasma Rifle",
		description: "Its bolts take time to arrive, so aim ahead of moving targets. They splash on impact.",
		rarity: "RARE",
		damage: 28,
		fireRate: 1.8,
		magazineSize: 60,
		energyCost: 10,
		reloadTime: 1.8,
		range: 25,
		accuracy: .97,
		recoil: .7,
		recoilRecovery: 1.6,
		projectileType: "plasma",
		fire: { mode: "single" },
		reload: { mode: "swap" }
	},
	[WeaponId.HeavyCannon]: {
		id: WeaponId.HeavyCannon,
		name: "Heavy Cannon",
		description: "Charges for a moment, then hits a whole group. Loads shell by shell.",
		rarity: "EPIC",
		damage: 70,
		fireRate: .8,
		magazineSize: 100,
		energyCost: 25,
		reloadTime: 2.8,
		range: 22,
		accuracy: .92,
		recoil: 1.6,
		recoilRecovery: 1.4,
		projectileType: "shell",
		fire: {
			mode: "charge",
			seconds: .4
		},
		reload: { mode: "rounds" }
	},
	[WeaponId.BurstLaser]: {
		id: WeaponId.BurstLaser,
		name: "Burst Laser",
		description: "Three precise shots with each tap. Best from afar.",
		rarity: "RARE",
		damage: 9,
		fireRate: 2,
		magazineSize: 24,
		energyCost: 1,
		reloadTime: 1.6,
		range: 35,
		accuracy: .98,
		recoil: .3,
		recoilRecovery: 1.8,
		projectileType: "beam",
		fire: {
			mode: "burst",
			shots: 3,
			interval: .07
		},
		reload: { mode: "swap" }
	}
};
/** Shots in a full magazine. */
function magazineShots({ magazineSize, energyCost }) {
	return Math.floor(magazineSize / energyCost);
}
// src/shared/progression/items.ts
/** Paint for the player's own weapon. How it looks is up to the game. */
var SkinId = {
	Standard: "SKIN_STANDARD",
	Ember: "SKIN_EMBER",
	Frost: "SKIN_FROST",
	Moss: "SKIN_MOSS",
	Brass: "SKIN_BRASS",
	Violet: "SKIN_VIOLET"
};
var SKIN_IDS = Object.values(SkinId);
/** Worn beside the callsign. The database relies on the prefix. */
var TitleId = {
	Recruit: "TITLE_RECRUIT",
	FirstStriker: "TITLE_FIRST_STRIKER",
	DeadEye: "TITLE_DEAD_EYE",
	Exterminator: "TITLE_EXTERMINATOR",
	WardenBreaker: "TITLE_WARDEN_BREAKER",
	Ghost: "TITLE_GHOST",
	Unbeaten: "TITLE_UNBEATEN",
	Veteran: "TITLE_VETERAN",
	Commander: "TITLE_COMMANDER"
};
var TITLE_IDS = Object.values(TitleId);
var START = { by: "start" };
var level$1 = (from) => ({
	by: "level",
	level: from
});
var reward$1 = (achievement) => ({
	by: "achievement",
	achievement
});
var skin = (name, unlock) => ({
	kind: "skin",
	name,
	unlock
});
var title = (name, unlock) => ({
	kind: "title",
	name,
	unlock
});
var powerUp = (id, unlock) => ({
	kind: "power-up",
	name: POWER_UPS[id].name,
	unlock
});
/** All free from the start, because none is meant to be better than the others. */
var weapon$1 = (id) => ({
	kind: "weapon",
	name: WEAPON_SPECS[id].name,
	unlock: START
});
/** Everything a player can own, and what for. */
var ITEMS = {
	PULSE_BLASTER: weapon$1("PULSE_BLASTER"),
	RAPID_LASER: weapon$1("RAPID_LASER"),
	PLASMA_RIFLE: weapon$1("PLASMA_RIFLE"),
	HEAVY_CANNON: weapon$1("HEAVY_CANNON"),
	BURST_LASER: weapon$1("BURST_LASER"),
	[SkinId.Standard]: skin("Standard", START),
	[SkinId.Ember]: skin("Ember", level$1(2)),
	[SkinId.Frost]: skin("Frost", level$1(4)),
	[SkinId.Moss]: skin("Moss", level$1(8)),
	[SkinId.Brass]: skin("Brass", reward$1(AchievementId.BossSlayer)),
	[SkinId.Violet]: skin("Violet", level$1(15)),
	[TitleId.Recruit]: title("Recruit", START),
	[TitleId.FirstStriker]: title("First Striker", reward$1(AchievementId.FirstBlood)),
	[TitleId.DeadEye]: title("Dead Eye", reward$1(AchievementId.Sharpshooter)),
	[TitleId.Exterminator]: title("Exterminator", reward$1(AchievementId.DroneHunter)),
	[TitleId.WardenBreaker]: title("Warden Breaker", reward$1(AchievementId.BossSlayer)),
	[TitleId.Ghost]: title("Ghost", reward$1(AchievementId.Untouchable)),
	[TitleId.Unbeaten]: title("Unbeaten", reward$1(AchievementId.WinStreak)),
	[TitleId.Veteran]: title("Veteran", level$1(10)),
	[TitleId.Commander]: title("Commander", level$1(20)),
	[PowerUpId.HealthBoost]: powerUp(PowerUpId.HealthBoost, START),
	[PowerUpId.ShieldBoost]: powerUp(PowerUpId.ShieldBoost, START),
	[PowerUpId.RapidFire]: powerUp(PowerUpId.RapidFire, level$1(2)),
	[PowerUpId.DamageBoost]: powerUp(PowerUpId.DamageBoost, level$1(3)),
	[PowerUpId.InfiniteAmmo]: powerUp(PowerUpId.InfiniteAmmo, level$1(5)),
	[PowerUpId.Overcharge]: powerUp(PowerUpId.Overcharge, level$1(7))
};
var ITEM_IDS = [
	...WEAPON_IDS,
	...SKIN_IDS,
	...TITLE_IDS,
	...POWER_UP_IDS
];
/** @param granted What was unlocked so far. What everyone has from the start is not part of it. */
function ownsItem(granted, id) {
	return ITEMS[id].unlock.by === "start" || granted.includes(id);
}
function isUnlocked({ unlock }, at) {
	switch (unlock.by) {
		case "start": return true;
		case "level": return at.level >= unlock.level;
		case "achievement": return at.achievements.includes(unlock.achievement);
	}
}
// src/shared/progression/levels.ts
var LEVEL_CURVE = {
	first: 250,
	growth: 1.12,
	roundTo: 10,
	maxLevel: 40
};
/** XP from this level to the next, or 0 at the last one. */
function xpToNext(level, curve = LEVEL_CURVE) {
	if (level >= curve.maxLevel) return 0;
	const exact = curve.first * curve.growth ** (level - 1);
	return Math.max(1, Math.round(exact / curve.roundTo) * curve.roundTo);
}
/** Only XP is ever stored. The level follows from it. */
function levelAt(xp, curve = LEVEL_CURVE) {
	let level = 1;
	let gained = Math.max(0, xp);
	let needed = xpToNext(level, curve);
	while (needed > 0 && gained >= needed) {
		gained -= needed;
		needed = xpToNext(++level, curve);
	}
	return {
		level,
		gained: needed > 0 ? gained : 0,
		needed
	};
}
// src/shared/progression/xp.ts
var XP = {
	kill: 10,
	assist: 5,
	win: 100,
	wave: 20,
	/** For hitting with every shot. Less in proportion, and nothing for a handful of shots. */
	accuracy: 60,
	accuracyMinShots: 20,
	/** Factor for all of these in solo matches. */
	difficulty: {
		EASY: .6,
		NORMAL: 1,
		HARD: 1.4,
		NIGHTMARE: 1.8
	}
};
var XP_SOURCES = [
	"kills",
	"assists",
	"win",
	"waves",
	"accuracy",
	"achievements"
];
/** What a match is worth, without achievements. Leaves out whatever is worth nothing. */
function awardXp(facts) {
	const { shots, hits, difficulty } = facts;
	const factor = difficulty ? XP.difficulty[difficulty] : 1;
	const share = shots >= XP.accuracyMinShots ? Math.min(1, hits / shots) : 0;
	const line = (source, count, xp) => ({
		source,
		count,
		xp: Math.round(xp * factor)
	});
	const won = facts.outcome === "won" ? 1 : 0;
	return [
		line("kills", facts.kills, facts.kills * XP.kill),
		line("assists", facts.assists, facts.assists * XP.assist),
		line("win", won, won * XP.win),
		line("waves", facts.waves, facts.waves * XP.wave),
		line("accuracy", Math.round(share * 100), share * XP.accuracy)
	].filter(({ xp }) => xp > 0);
}
// src/shared/progression/Progress.ts
/** The only place where progress is made, on the server as well as on the phone. */
function applyMatch(before, facts) {
	const stats = addFacts(before.stats, facts);
	const earned = ACHIEVEMENT_IDS.filter((id) => !before.achievements.includes(id) && isEarned(ACHIEVEMENTS[id], facts, stats));
	const lines = awardXp(facts);
	if (earned.length > 0) {
		const xp = earned.reduce((sum, id) => sum + ACHIEVEMENTS[id].xp, 0);
		lines.push({
			source: "achievements",
			count: earned.length,
			xp
		});
	}
	const gained = lines.reduce((sum, line) => sum + line.xp, 0);
	const xp = before.xp + gained;
	const achievements = [...before.achievements, ...earned];
	const { level } = levelAt(xp);
	const items = ITEM_IDS.filter((id) => {
		const { unlock } = ITEMS[id];
		if (unlock.by === "start" || before.items.includes(id)) return false;
		return isUnlocked(ITEMS[id], {
			level,
			achievements
		});
	});
	return {
		progress: {
			xp,
			stats,
			achievements,
			items: [...before.items, ...items]
		},
		reward: {
			lines,
			gained,
			xp,
			achievements: earned,
			items
		}
	};
}
// src/shared/progression/stored.ts
/**
* Reads progress that comes from storage or from the network. Keeps whatever makes sense and drops the
* rest, such as achievements that a newer version knows.
*/
function parseProgress(input) {
	const source = isObject$1(input) ? input : {};
	const stats = isObject$1(source["stats"]) ? source["stats"] : {};
	return {
		xp: toCount(source["xp"]),
		stats: readStats((stat) => stats[stat]),
		achievements: known(source["achievements"], ACHIEVEMENT_IDS),
		items: parseItems(source["items"])
	};
}
function parseItems(input) {
	return known(input, ITEM_IDS);
}
/** Holds a row for each account that has finished a match. */
var PROGRESS_TABLE = "player_statistics";
/** What to ask the database for, in the words of PostgREST. RLS decides whose rows come back. */
var PROGRESS_QUERY = "select=*,player_achievements(achievement),inventory(item),player_weapons(weapon),player_loadout(title)";
/** The answer to `PROGRESS_QUERY`: one row, or none for a player who has not finished a match yet. */
function parseProgressRows(input) {
	if (!Array.isArray(input)) throw new Error("The database has sent something else than rows");
	const row = input[0];
	if (!isObject$1(row)) return {
		progress: parseProgress(void 0),
		version: 0,
		title: null
	};
	const names = (table, column) => {
		const rows = row[table];
		return Array.isArray(rows) ? rows.map((entry) => isObject$1(entry) ? entry[column] : void 0) : [];
	};
	const loadout = row["player_loadout"];
	const title = isObject$1(loadout) ? loadout["title"] : void 0;
	return {
		progress: {
			xp: toCount(row["xp"]),
			stats: readStats((stat) => row[toColumn(stat)]),
			achievements: known(names("player_achievements", "achievement"), ACHIEVEMENT_IDS),
			items: parseItems([...names("inventory", "item"), ...names("player_weapons", "weapon")])
		},
		version: toCount(row["version"]),
		title: TITLE_IDS.find((id) => id === title) ?? null
	};
}
/** Statistics under the names of their columns. */
function toColumns(stats) {
	return Object.fromEntries(CAREER_STATS.map((stat) => [toColumn(stat), stats[stat]]));
}
function toColumn(stat) {
	return stat.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}
function readStats(read) {
	const stats = { ...NO_STATS };
	for (const stat of CAREER_STATS) stats[stat] = toCount(read(stat));
	return stats;
}
/** Those that this version knows, each once. */
function known(input, ids) {
	return Array.isArray(input) ? ids.filter((id) => input.includes(id)) : [];
}
function isObject$1(input) {
	return typeof input === "object" && input !== null;
}
function toCount(input) {
	return Number.isSafeInteger(input) && Number(input) > 0 ? Number(input) : 0;
}
// server/ProgressStore.ts
/** How often progress is worked out again because something else has changed it in the meantime. */
var MAX_CONFLICTS = 5;
/**
* Reads and writes the progress of accounts. The only code anywhere that adds XP to an account.
*/
var ProgressStore = class {
	database;
	retryDelays;
	constructor(options) {
		this.database = new Database(options);
		this.retryDelays = options.retryDelays ?? [
			1e3,
			5e3,
			2e4
		];
	}
	/** @returns The account that a token belongs to, or `null` if the token is worth nothing. */
	async identify(token) {
		if (!/^[\w-]+(\.[\w-]+){2}$/.test(token)) return null;
		const response = await this.database.send("GET", "/auth/v1/user", { token });
		if (response.status >= 400 && response.status < 500 && response.status !== 429) return null;
		if (!response.ok) throw new Error(`The account service has answered ${response.status}`);
		const user = await response.json();
		if (user?.is_anonymous === true) return null;
		return isUuid(user?.id) ? user.id : null;
	}
	async load(accountId) {
		const [progress, profile] = await Promise.all([this.loadProgress(accountId), this.database.read(`/rest/v1/profiles?select=username,avatar&user_id=eq.${accountId}`)]);
		return {
			...progress,
			profile: parseProfileRows(profile)
		};
	}
	/**
	* Works out what a match has brought and stores it. May be repeated without harm.
	* @param ranked Whether it counts for the leaderboards.
	* @returns `null` if the match had been stored before.
	*/
	async record(accountId, report, { facts, team }, ranked) {
		for (let attempt = 0;; attempt++) try {
			return await this.tryRecord(accountId, report, facts, team, ranked);
		} catch (error) {
			const delay = this.retryDelays[attempt];
			if (error instanceof RefusedError || delay === void 0) throw error;
			await new Promise((resolve) => setTimeout(resolve, delay));
		}
	}
	async tryRecord(accountId, { matchId, mode, seconds, result }, facts, team, ranked) {
		for (let i = 0; i < MAX_CONFLICTS; i++) {
			const before = await this.loadProgress(accountId);
			const { progress, reward } = applyMatch(before.progress, facts);
			const { outcome, kills, assists, deaths, shots, hits, score } = facts;
			const answer = await this.database.call("record_match", {
				p_user_id: accountId,
				p_version: before.version,
				p_match: {
					match_id: matchId,
					mode,
					reason: result.reason,
					winning_team: result.winningTeam,
					team,
					outcome,
					seconds: Math.round(seconds),
					score,
					kills,
					assists,
					deaths,
					shots,
					hits,
					xp_gained: reward.gained,
					ranked
				},
				p_stats: toColumns(progress.stats),
				p_achievements: reward.achievements,
				p_items: reward.items
			});
			if (answer === "stored") return reward;
			if (answer === "duplicate") return null;
			if (answer !== "conflict") throw new RefusedError("Unknown answer from record_match");
		}
		throw new Error("The progress kept changing");
	}
	async loadProgress(accountId) {
		if (!isUuid(accountId)) throw new RefusedError("Not an account");
		const query = `user_id=eq.${accountId}&${PROGRESS_QUERY}`;
		return parseProgressRows(await this.database.read(`/rest/v1/${PROGRESS_TABLE}?${query}`));
	}
};
function isUuid(input) {
	return typeof input === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input);
}
// server/RoomDirectory.ts
var log$3 = createLogger("directory");
/**
* Tells the database which rooms are open, for those who look for one. Only what changes a few times a
* minute, all rooms together, and at most once per interval. Nothing here ever reads it back: if the
* database is away, everybody plays on.
*/
var RoomDirectory = class {
	database;
	server;
	rooms = /* @__PURE__ */ new Map();
	closed = [];
	/** Whether what an earlier run of this server may have left behind is gone. */
	cleared = false;
	failing = false;
	work;
	timer;
	/** @param server Names this process. Two that run at the same time need different names. */
	constructor(database, server, interval = 1e3) {
		this.database = database;
		this.server = server;
		this.timer = setInterval(() => {
			this.work ??= this.flush().finally(() => {
				this.work = void 0;
			});
		}, interval);
	}
	onRoomChange = (room, accounts) => {
		const known = this.rooms.get(room.code);
		const id = known?.id ?? randomUUID();
		const row = {
			id,
			code: room.code,
			visibility: room.visibility,
			mode: room.mode,
			state: room.match ? "playing" : "waiting",
			players: room.players.length,
			members: room.players.flatMap(({ playerId, team }) => {
				const user_id = accounts.get(playerId);
				return user_id === void 0 ? [] : [{
					user_id,
					team,
					is_host: playerId === room.hostId
				}];
			})
		};
		if (row.players === 0) return;
		if (known) known.row = row;
		else this.rooms.set(room.code, {
			id,
			row,
			stored: ""
		});
	};
	onRoomClosed = (code) => {
		const room = this.rooms.get(code);
		if (!room) return;
		this.rooms.delete(code);
		this.closed.push(room.id);
	};
	/** Takes all rooms of this server off the list. */
	async close() {
		clearInterval(this.timer);
		await this.work;
		try {
			await this.clear();
		} catch (error) {
			log$3.warn("The rooms stay listed until the next start.", error);
		}
	}
	async flush() {
		const { closed } = this;
		const changed = [...this.rooms.values()].map((entry) => ({
			entry,
			row: entry.row,
			text: JSON.stringify(entry.row)
		})).filter(({ entry, text }) => text !== entry.stored);
		if (this.cleared && changed.length === 0 && closed.length === 0) return;
		try {
			if (!this.cleared) await this.clear();
			this.cleared = true;
			if (changed.length > 0 || closed.length > 0) await this.database.call("sync_rooms", {
				p_server: this.server,
				p_rooms: changed.map(({ row }) => row),
				p_closed: closed
			});
		} catch (error) {
			if (!this.failing) log$3.warn("The list of rooms could not be stored.", error);
			this.failing = true;
			return;
		}
		if (this.failing) log$3.info("The list of rooms is up to date again.");
		this.failing = false;
		for (const { entry, text } of changed) entry.stored = text;
		this.closed = this.closed.slice(closed.length);
	}
	clear() {
		return this.database.remove(`/rest/v1/rooms?server=eq.${encodeURIComponent(this.server)}`);
	}
};
// server/site.ts
/** What lies next to the page. Anything else in the folder stays private, such as the code of this server. */
var TOP_FILES = [
	"index.html",
	"favicon.svg",
	"licenses.txt",
	"licenses-vision.txt"
];
/** Every name in there carries a fingerprint of the content, so it never changes. */
var ASSETS = "assets";
var TYPES = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".txt": "text/plain; charset=utf-8",
	".svg": "image/svg+xml",
	".wasm": "application/wasm",
	".woff2": "font/woff2"
};
/** What a page cannot say about itself, see SECURITY.md. */
var HEADERS = {
	"Content-Security-Policy": `frame-ancestors 'none'`,
	"Permissions-Policy": "camera=(self), accelerometer=(self), gyroscope=(self), magnetometer=(self), xr-spatial-tracking=(self), microphone=(), geolocation=(), payment=(), usb=()",
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "no-referrer",
	"Cross-Origin-Opener-Policy": "same-origin"
};
/**
* The game itself, so that a single server is all it takes to play with friends. All files are read once, and
* only those can be asked for, whatever a request names.
* @param origins Where the page will be, if known.
*/
async function loadSite(folder, origins = []) {
	const names = [...TOP_FILES, ...(await readdir(join(folder, ASSETS))).map((name) => `${ASSETS}/${name}`)];
	const files = /* @__PURE__ */ new Map();
	const load = async (name) => {
		const [plain, br, gzip] = await Promise.all([
			readFile(join(folder, name)),
			readIfThere(names, folder, `${name}.br`),
			readIfThere(names, folder, `${name}.gz`)
		]);
		files.set(`/${name}`, {
			type: TYPES[extname(name)] ?? "application/octet-stream",
			caching: name.startsWith(ASSETS) ? "public, max-age=31536000, immutable" : "no-cache",
			plain,
			br,
			gzip
		});
	};
	await Promise.all(names.filter((name) => !/\.(br|gz)$/.test(name)).map(load));
	const page = files.get("/index.html");
	if (!page) throw new Error(`There is no page in ${folder}`);
	const changed = {
		...page,
		plain: Buffer.from(announceRooms(page.plain.toString(), origins))
	};
	files.set("/index.html", {
		...changed,
		br: void 0,
		gzip: void 0
	});
	return ({ method, url = "/", headers }, response) => {
		const path = url.split("?")[0] ?? "/";
		const file = files.get(path === "/" ? "/index.html" : path);
		if (!file || method !== "GET" && method !== "HEAD") return false;
		const accepted = headers["accept-encoding"]?.toString() ?? "";
		const encoding = file.br && /\bbr\b/.test(accepted) ? "br" : file.gzip && /\bgzip\b/.test(accepted) ? "gzip" : void 0;
		const body = (encoding && file[encoding]) ?? file.plain;
		response.writeHead(200, {
			...HEADERS,
			"Content-Type": file.type,
			"Content-Length": body.length,
			"Cache-Control": file.caching,
			Vary: "Accept-Encoding",
			...encoding && { "Content-Encoding": encoding }
		});
		response.end(method === "HEAD" ? void 0 : body);
		return true;
	};
}
/** Tells the page that rooms are on its own server, which `src/config/rooms.ts` looks for. */
function announceRooms(html, origins) {
	const sockets = origins.map((origin) => ` ${origin.replace(/^http/, "ws")}`).join("");
	return html.replace(/connect-src ('|&#39;)self\1/, (start) => start + sockets).replace("</head>", () => "<meta name=\"room-server\" content=\"/rooms\" /></head>");
}
function readIfThere(names, folder, name) {
	return names.includes(name) ? readFile(join(folder, name)) : void 0;
}
// node_modules/ws/lib/constants.js
var require_constants = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var BINARY_TYPES = [
		"nodebuffer",
		"arraybuffer",
		"fragments"
	];
	var hasBlob = typeof Blob !== "undefined";
	if (hasBlob) BINARY_TYPES.push("blob");
	module.exports = {
		BINARY_TYPES,
		CLOSE_TIMEOUT: 3e4,
		EMPTY_BUFFER: Buffer.alloc(0),
		GUID: "258EAFA5-E914-47DA-95CA-C5AB0DC85B11",
		hasBlob,
		kForOnEventAttribute: Symbol("kIsForOnEventAttribute"),
		kListener: Symbol("kListener"),
		kStatusCode: Symbol("status-code"),
		kWebSocket: Symbol("websocket"),
		NOOP: () => {}
	};
}));
// __vite-optional-peer-dep:bufferutil:ws
var __vite_optional_peer_dep_bufferutil_ws_exports = /* @__PURE__ */ __exportAll({ default: () => __vite_optional_peer_dep_bufferutil_ws_default });
var __vite_optional_peer_dep_bufferutil_ws_default;
var init___vite_optional_peer_dep_bufferutil_ws = __esmMin((() => {
	__vite_optional_peer_dep_bufferutil_ws_default = {};
	throw new Error(`Could not resolve "bufferutil" imported by "ws". Is it installed?`);
}));
// node_modules/ws/lib/buffer-util.js
var require_buffer_util = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var { websocketMask, websocketUnmask } = __require("http");
	var { types: { isAnyArrayBuffer } } = __require("util");
	var { EMPTY_BUFFER } = require_constants();
	var FastBuffer = Buffer[Symbol.species];
	/**
	* Merges an array of buffers into a new buffer.
	*
	* @param {Buffer[]} list The array of buffers to concat
	* @param {Number} totalLength The total length of buffers in the list
	* @return {Buffer} The resulting buffer
	* @public
	*/
	function concat(list, totalLength) {
		if (list.length === 0) return EMPTY_BUFFER;
		if (list.length === 1) return list[0];
		const target = Buffer.allocUnsafe(totalLength);
		let offset = 0;
		for (let i = 0; i < list.length; i++) {
			const buf = list[i];
			target.set(buf, offset);
			offset += buf.length;
		}
		if (offset < totalLength) return new FastBuffer(target.buffer, target.byteOffset, offset);
		return target;
	}
	/**
	* Merges an array of buffers into a new unpooled buffer.
	*
	* @param {Buffer[]} list The array of buffers to concat
	* @param {Number} totalLength The total length of buffers in the list
	* @return {Buffer} The resulting buffer
	* @public
	*/
	function concatSlow(list, totalLength) {
		if (list.length === 0) return EMPTY_BUFFER;
		if (list.length === 1) {
			const buf = list[0];
			if (buf.length === buf.buffer.byteLength) return buf;
			const target = Buffer.allocUnsafeSlow(buf.length);
			target.set(buf);
			return target;
		}
		const target = Buffer.allocUnsafeSlow(totalLength);
		let offset = 0;
		for (let i = 0; i < list.length; i++) {
			const buf = list[i];
			target.set(buf, offset);
			offset += buf.length;
		}
		if (offset < totalLength) return new FastBuffer(target.buffer, target.byteOffset, offset);
		return target;
	}
	/**
	* Masks a buffer using the given mask.
	*
	* @param {Buffer} source The buffer to mask
	* @param {Buffer} mask The mask to use
	* @param {Buffer} output The buffer where to store the result
	* @param {Number} offset The offset at which to start writing
	* @param {Number} length The number of bytes to mask.
	* @public
	*/
	function _mask(source, mask, output, offset, length) {
		for (let i = 0; i < length; i++) output[offset + i] = source[i] ^ mask[i & 3];
	}
	/**
	* Unmasks a buffer using the given mask.
	*
	* @param {Buffer} buffer The buffer to unmask
	* @param {Buffer} mask The mask to use
	* @public
	*/
	function _unmask(buffer, mask) {
		for (let i = 0; i < buffer.length; i++) buffer[i] ^= mask[i & 3];
	}
	/**
	* Converts a buffer to an `ArrayBuffer`.
	*
	* @param {Buffer} buf The buffer to convert
	* @return {ArrayBuffer} Converted buffer
	* @public
	*/
	function toArrayBuffer(buf) {
		if (buf.length === buf.buffer.byteLength) return buf.buffer;
		return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);
	}
	/**
	* Converts `data` to a `Buffer`.
	*
	* @param {*} data The data to convert
	* @return {Buffer} The buffer
	* @throws {TypeError}
	* @public
	*/
	function toBuffer(data) {
		toBuffer.readOnly = true;
		if (Buffer.isBuffer(data)) return data;
		let buf;
		if (isAnyArrayBuffer(data)) buf = new FastBuffer(data);
		else if (ArrayBuffer.isView(data)) buf = new FastBuffer(data.buffer, data.byteOffset, data.byteLength);
		else {
			buf = Buffer.from(data);
			toBuffer.readOnly = false;
		}
		return buf;
	}
	module.exports = {
		concat,
		concatSlow,
		mask: _mask,
		toArrayBuffer,
		toBuffer,
		unmask: _unmask
	};
	/* istanbul ignore else */
	if (websocketMask) {
		module.exports.mask = function(source, mask, output, offset, length) {
			if (length < 24) _mask(source, mask, output, offset, length);
			else websocketMask(source, mask, output, offset, length);
		};
		module.exports.unmask = function(buffer, mask) {
			if (buffer.length < 24) _unmask(buffer, mask);
			else websocketUnmask(buffer, mask);
		};
	} else if (!process.env.WS_NO_BUFFER_UTIL) try {
		const bufferUtil = (init___vite_optional_peer_dep_bufferutil_ws(), __requireESM(__vite_optional_peer_dep_bufferutil_ws_exports));
		module.exports.mask = function(source, mask, output, offset, length) {
			if (length < 48) _mask(source, mask, output, offset, length);
			else bufferUtil.mask(source, mask, output, offset, length);
		};
		module.exports.unmask = function(buffer, mask) {
			if (buffer.length < 32) _unmask(buffer, mask);
			else bufferUtil.unmask(buffer, mask);
		};
	} catch (e) {}
}));
// node_modules/ws/lib/limiter.js
var require_limiter = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var kDone = Symbol("kDone");
	var kRun = Symbol("kRun");
	/**
	* A very simple job queue with adjustable concurrency. Adapted from
	* https://github.com/STRML/async-limiter
	*/
	var Limiter = class {
		/**
		* Creates a new `Limiter`.
		*
		* @param {Number} [concurrency=Infinity] The maximum number of jobs allowed
		*     to run concurrently
		*/
		constructor(concurrency) {
			this[kDone] = () => {
				this.pending--;
				this[kRun]();
			};
			this.concurrency = concurrency || 1e400;
			this.jobs = [];
			this.pending = 0;
		}
		/**
		* Adds a job to the queue.
		*
		* @param {Function} job The job to run
		* @public
		*/
		add(job) {
			this.jobs.push(job);
			this[kRun]();
		}
		/**
		* Removes a job from the queue and runs it if possible.
		*
		* @private
		*/
		[kRun]() {
			if (this.pending === this.concurrency) return;
			if (this.jobs.length) {
				const job = this.jobs.shift();
				this.pending++;
				job(this[kDone]);
			}
		}
	};
	module.exports = Limiter;
}));
// node_modules/ws/lib/permessage-deflate.js
var require_permessage_deflate = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var zlib = __require("zlib");
	var bufferUtil = require_buffer_util();
	var Limiter = require_limiter();
	var { kStatusCode, NOOP } = require_constants();
	var FastBuffer = Buffer[Symbol.species];
	var TRAILER = Buffer.from([
		0,
		0,
		255,
		255
	]);
	var kPerMessageDeflate = Symbol("permessage-deflate");
	var kTotalLength = Symbol("total-length");
	var kCallback = Symbol("callback");
	var kBuffers = Symbol("buffers");
	var windowBitsRegex = /^(?:[89]|1[0-5])$/;
	var zlibLimiter;
	/**
	* permessage-deflate implementation.
	*/
	var PerMessageDeflate = class {
		/**
		* Creates a PerMessageDeflate instance.
		*
		* @param {Object} [options] Configuration options
		* @param {(Boolean|Number)} [options.clientMaxWindowBits] Advertise support
		*     for, or request, a custom client window size
		* @param {Boolean} [options.clientNoContextTakeover=false] Advertise/
		*     acknowledge disabling of client context takeover
		* @param {Number} [options.concurrencyLimit=10] The number of concurrent
		*     calls to zlib
		* @param {Boolean} [options.isServer=false] Create the instance in either
		*     server or client mode
		* @param {Number} [options.maxPayload=0] The maximum allowed message length
		* @param {(Boolean|Number)} [options.serverMaxWindowBits] Request/confirm the
		*     use of a custom server window size
		* @param {Boolean} [options.serverNoContextTakeover=false] Request/accept
		*     disabling of server context takeover
		* @param {Number} [options.threshold=1024] Size (in bytes) below which
		*     messages should not be compressed if context takeover is disabled
		* @param {Object} [options.zlibDeflateOptions] Options to pass to zlib on
		*     deflate
		* @param {Object} [options.zlibInflateOptions] Options to pass to zlib on
		*     inflate
		*/
		constructor(options) {
			this._options = options || {};
			this._threshold = this._options.threshold !== void 0 ? this._options.threshold : 1024;
			this._maxPayload = this._options.maxPayload | 0;
			this._isServer = !!this._options.isServer;
			this._deflate = null;
			this._inflate = null;
			this.params = null;
			if (!zlibLimiter) zlibLimiter = new Limiter(this._options.concurrencyLimit !== void 0 ? this._options.concurrencyLimit : 10);
		}
		/**
		* @type {String}
		*/
		static get extensionName() {
			return "permessage-deflate";
		}
		/**
		* Create an extension negotiation offer.
		*
		* @return {Object} Extension parameters
		* @public
		*/
		offer() {
			const params = {};
			if (this._options.serverNoContextTakeover) params.server_no_context_takeover = true;
			if (this._options.clientNoContextTakeover) params.client_no_context_takeover = true;
			if (this._options.serverMaxWindowBits) params.server_max_window_bits = this._options.serverMaxWindowBits;
			if (this._options.clientMaxWindowBits) params.client_max_window_bits = this._options.clientMaxWindowBits;
			else if (this._options.clientMaxWindowBits == null) params.client_max_window_bits = true;
			return params;
		}
		/**
		* Accept an extension negotiation offer/response.
		*
		* @param {Array} configurations The extension negotiation offers/response
		* @return {Object} Accepted configuration
		* @public
		*/
		accept(configurations) {
			configurations = this.normalizeParams(configurations);
			this.params = this._isServer ? this.acceptAsServer(configurations) : this.acceptAsClient(configurations);
			return this.params;
		}
		/**
		* Releases all resources used by the extension.
		*
		* @public
		*/
		cleanup() {
			if (this._inflate) {
				this._inflate.close();
				this._inflate = null;
			}
			if (this._deflate) {
				const callback = this._deflate[kCallback];
				this._deflate.close();
				this._deflate = null;
				if (callback) callback(/* @__PURE__ */ new Error("The deflate stream was closed while data was being processed"));
			}
		}
		/**
		*  Accept an extension negotiation offer.
		*
		* @param {Array} offers The extension negotiation offers
		* @return {Object} Accepted configuration
		* @private
		*/
		acceptAsServer(offers) {
			const opts = this._options;
			const accepted = offers.find((params) => {
				if (opts.serverNoContextTakeover === false && params.server_no_context_takeover || params.server_max_window_bits && (opts.serverMaxWindowBits === false || typeof opts.serverMaxWindowBits === "number" && opts.serverMaxWindowBits > params.server_max_window_bits) || typeof opts.clientMaxWindowBits === "number" && (typeof params.client_max_window_bits === "number" ? opts.clientMaxWindowBits > params.client_max_window_bits : !params.client_max_window_bits)) return false;
				return true;
			});
			if (!accepted) throw new Error("None of the extension offers can be accepted");
			if (opts.serverNoContextTakeover) accepted.server_no_context_takeover = true;
			if (opts.clientNoContextTakeover) accepted.client_no_context_takeover = true;
			if (typeof opts.serverMaxWindowBits === "number") accepted.server_max_window_bits = opts.serverMaxWindowBits;
			if (typeof opts.clientMaxWindowBits === "number") accepted.client_max_window_bits = opts.clientMaxWindowBits;
			else if (accepted.client_max_window_bits === true || opts.clientMaxWindowBits === false) delete accepted.client_max_window_bits;
			return accepted;
		}
		/**
		* Accept the extension negotiation response.
		*
		* @param {Array} response The extension negotiation response
		* @return {Object} Accepted configuration
		* @private
		*/
		acceptAsClient(response) {
			if (response.length > 1) throw new Error("Multiple extension negotiation responses");
			const params = response[0];
			if (!params.client_no_context_takeover) {
				if (this._options.clientNoContextTakeover) params.client_no_context_takeover = true;
			} else if (this._options.clientNoContextTakeover === false) throw new Error("Unexpected parameter \"client_no_context_takeover\"");
			if (this._options.serverNoContextTakeover && !params.server_no_context_takeover) throw new Error("Missing parameter \"server_no_context_takeover\"");
			if (!params.client_max_window_bits) {
				if (typeof this._options.clientMaxWindowBits === "number") params.client_max_window_bits = this._options.clientMaxWindowBits;
			} else if (this._options.clientMaxWindowBits === false || typeof this._options.clientMaxWindowBits === "number" && params.client_max_window_bits > this._options.clientMaxWindowBits) throw new Error("Unexpected or invalid parameter \"client_max_window_bits\"");
			if (typeof this._options.serverMaxWindowBits === "number" && (!params.server_max_window_bits || params.server_max_window_bits > this._options.serverMaxWindowBits)) throw new Error("Missing or invalid parameter \"server_max_window_bits\"");
			return params;
		}
		/**
		* Normalize parameters.
		*
		* @param {Array} configurations The extension negotiation offers/response
		* @return {Array} The offers/response with normalized parameters
		* @private
		*/
		normalizeParams(configurations) {
			configurations.forEach((params) => {
				Object.keys(params).forEach((key) => {
					let value = params[key];
					if (value.length > 1) throw new Error(`Parameter "${key}" must have only a single value`);
					value = value[0];
					if (key === "client_max_window_bits") {
						if (value !== true) {
							if (!windowBitsRegex.test(value)) throw new TypeError(`Invalid value for parameter "${key}": ${value}`);
							value = +value;
						} else if (!this._isServer) throw new TypeError(`Invalid value for parameter "${key}": ${value}`);
					} else if (key === "server_max_window_bits") {
						if (!windowBitsRegex.test(value)) throw new TypeError(`Invalid value for parameter "${key}": ${value}`);
						value = +value;
					} else if (key === "client_no_context_takeover" || key === "server_no_context_takeover") {
						if (value !== true) throw new TypeError(`Invalid value for parameter "${key}": ${value}`);
					} else throw new Error(`Unknown parameter "${key}"`);
					params[key] = value;
				});
			});
			return configurations;
		}
		/**
		* Decompress data. Concurrency limited.
		*
		* @param {Buffer} data Compressed data
		* @param {Boolean} fin Specifies whether or not this is the last fragment
		* @param {Function} callback Callback
		* @public
		*/
		decompress(data, fin, callback) {
			zlibLimiter.add((done) => {
				this._decompress(data, fin, (err, result) => {
					done();
					callback(err, result);
				});
			});
		}
		/**
		* Compress data. Concurrency limited.
		*
		* @param {(Buffer|String)} data Data to compress
		* @param {Boolean} fin Specifies whether or not this is the last fragment
		* @param {Function} callback Callback
		* @public
		*/
		compress(data, fin, callback) {
			zlibLimiter.add((done) => {
				this._compress(data, fin, (err, result) => {
					done();
					callback(err, result);
				});
			});
		}
		/**
		* Decompress data.
		*
		* @param {Buffer} data Compressed data
		* @param {Boolean} fin Specifies whether or not this is the last fragment
		* @param {Function} callback Callback
		* @private
		*/
		_decompress(data, fin, callback) {
			const endpoint = this._isServer ? "client" : "server";
			if (!this._inflate) {
				const key = `${endpoint}_max_window_bits`;
				const windowBits = typeof this.params[key] !== "number" ? zlib.Z_DEFAULT_WINDOWBITS : this.params[key];
				this._inflate = zlib.createInflateRaw({
					...this._options.zlibInflateOptions,
					windowBits
				});
				this._inflate[kPerMessageDeflate] = this;
				this._inflate[kTotalLength] = 0;
				this._inflate[kBuffers] = [];
				this._inflate.on("error", inflateOnError);
				this._inflate.on("data", inflateOnData);
			}
			this._inflate[kCallback] = callback;
			this._inflate.write(data);
			if (fin) this._inflate.write(TRAILER);
			this._inflate.flush(() => {
				if (!this._inflate) return;
				const data = (fin ? bufferUtil.concat : bufferUtil.concatSlow)(this._inflate[kBuffers], this._inflate[kTotalLength]);
				if (this._inflate._readableState.endEmitted) {
					this._inflate.close();
					this._inflate = null;
				} else {
					this._inflate[kTotalLength] = 0;
					this._inflate[kBuffers] = [];
					if (fin && this.params[`${endpoint}_no_context_takeover`]) this._inflate.reset();
				}
				callback(null, data);
			});
		}
		/**
		* Compress data.
		*
		* @param {(Buffer|String)} data Data to compress
		* @param {Boolean} fin Specifies whether or not this is the last fragment
		* @param {Function} callback Callback
		* @private
		*/
		_compress(data, fin, callback) {
			const endpoint = this._isServer ? "server" : "client";
			if (!this._deflate) {
				const key = `${endpoint}_max_window_bits`;
				const windowBits = typeof this.params[key] !== "number" ? zlib.Z_DEFAULT_WINDOWBITS : this.params[key];
				this._deflate = zlib.createDeflateRaw({
					...this._options.zlibDeflateOptions,
					windowBits
				});
				this._deflate[kTotalLength] = 0;
				this._deflate[kBuffers] = [];
				this._deflate.on("data", deflateOnData);
			}
			this._deflate[kCallback] = callback;
			this._deflate.write(data);
			this._deflate.flush(zlib.Z_SYNC_FLUSH, () => {
				if (!this._deflate) return;
				let data = bufferUtil.concat(this._deflate[kBuffers], this._deflate[kTotalLength]);
				if (fin) data = new FastBuffer(data.buffer, data.byteOffset, data.length - 4);
				this._deflate[kCallback] = null;
				this._deflate[kTotalLength] = 0;
				this._deflate[kBuffers] = [];
				if (fin && this.params[`${endpoint}_no_context_takeover`]) this._deflate.reset();
				callback(null, data);
			});
		}
	};
	module.exports = PerMessageDeflate;
	/**
	* The listener of the `zlib.DeflateRaw` stream `'data'` event.
	*
	* @param {Buffer} chunk A chunk of data
	* @private
	*/
	function deflateOnData(chunk) {
		this[kBuffers].push(chunk);
		this[kTotalLength] += chunk.length;
	}
	/**
	* The listener of the `zlib.InflateRaw` stream `'data'` event.
	*
	* @param {Buffer} chunk A chunk of data
	* @private
	*/
	function inflateOnData(chunk) {
		this[kTotalLength] += chunk.length;
		if (this[kPerMessageDeflate]._maxPayload < 1 || this[kTotalLength] <= this[kPerMessageDeflate]._maxPayload) {
			this[kBuffers].push(chunk);
			return;
		}
		this.removeListener("data", inflateOnData);
		this.removeListener("error", inflateOnError);
		this.on("error", NOOP);
		this.close();
		this[kPerMessageDeflate]._inflate = null;
		const err = /* @__PURE__ */ new RangeError("Max payload size exceeded");
		err.code = "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH";
		err[kStatusCode] = 1009;
		this[kCallback](err);
	}
	/**
	* The listener of the `zlib.InflateRaw` stream `'error'` event.
	*
	* @param {Error} err The emitted error
	* @private
	*/
	function inflateOnError(err) {
		this[kPerMessageDeflate]._inflate = null;
		err[kStatusCode] = 1007;
		this[kCallback](err);
	}
}));
// __vite-optional-peer-dep:utf-8-validate:ws
var __vite_optional_peer_dep_utf_8_validate_ws_exports = /* @__PURE__ */ __exportAll({ default: () => __vite_optional_peer_dep_utf_8_validate_ws_default });
var __vite_optional_peer_dep_utf_8_validate_ws_default;
var init___vite_optional_peer_dep_utf_8_validate_ws = __esmMin((() => {
	__vite_optional_peer_dep_utf_8_validate_ws_default = {};
	throw new Error(`Could not resolve "utf-8-validate" imported by "ws". Is it installed?`);
}));
// node_modules/ws/lib/validation.js
var require_validation = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var { isUtf8 } = __require("buffer");
	var { hasBlob } = require_constants();
	/**
	* Checks if a status code is allowed in a close frame.
	*
	* @param {Number} code The status code
	* @return {Boolean} `true` if the status code is valid, else `false`
	* @public
	*/
	function isValidStatusCode(code) {
		return code >= 1e3 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006 || code >= 3e3 && code <= 4999;
	}
	/**
	* Checks if a given buffer contains only correct UTF-8.
	* Ported from https://www.cl.cam.ac.uk/%7Emgk25/ucs/utf8_check.c by
	* Markus Kuhn.
	*
	* @param {Buffer} buf The buffer to check
	* @return {Boolean} `true` if `buf` contains only correct UTF-8, else `false`
	* @public
	*/
	function _isValidUTF8(buf) {
		const len = buf.length;
		let i = 0;
		while (i < len) if ((buf[i] & 128) === 0) i++;
		else if ((buf[i] & 224) === 192) {
			if (i + 1 === len || (buf[i + 1] & 192) !== 128 || (buf[i] & 254) === 192) return false;
			i += 2;
		} else if ((buf[i] & 240) === 224) {
			if (i + 2 >= len || (buf[i + 1] & 192) !== 128 || (buf[i + 2] & 192) !== 128 || buf[i] === 224 && (buf[i + 1] & 224) === 128 || buf[i] === 237 && (buf[i + 1] & 224) === 160) return false;
			i += 3;
		} else if ((buf[i] & 248) === 240) {
			if (i + 3 >= len || (buf[i + 1] & 192) !== 128 || (buf[i + 2] & 192) !== 128 || (buf[i + 3] & 192) !== 128 || buf[i] === 240 && (buf[i + 1] & 240) === 128 || buf[i] === 244 && buf[i + 1] > 143 || buf[i] > 244) return false;
			i += 4;
		} else return false;
		return true;
	}
	/**
	* Determines whether a value is a `Blob`.
	*
	* @param {*} value The value to be tested
	* @return {Boolean} `true` if `value` is a `Blob`, else `false`
	* @private
	*/
	function isBlob(value) {
		return hasBlob && typeof value === "object" && typeof value.arrayBuffer === "function" && typeof value.type === "string" && typeof value.stream === "function" && (value[Symbol.toStringTag] === "Blob" || value[Symbol.toStringTag] === "File");
	}
	module.exports = {
		isBlob,
		isValidStatusCode,
		isValidUTF8: _isValidUTF8,
		tokenChars: [
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			1,
			0,
			1,
			1,
			1,
			1,
			1,
			0,
			0,
			1,
			1,
			0,
			1,
			1,
			0,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			0,
			0,
			0,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			0,
			1,
			0,
			1,
			0
		]
	};
	/* istanbul ignore else */
	if (isUtf8) module.exports.isValidUTF8 = function(buf) {
		return buf.length < 24 ? _isValidUTF8(buf) : isUtf8(buf);
	};
	else if (!process.env.WS_NO_UTF_8_VALIDATE) try {
		const isValidUTF8 = (init___vite_optional_peer_dep_utf_8_validate_ws(), __requireESM(__vite_optional_peer_dep_utf_8_validate_ws_exports));
		module.exports.isValidUTF8 = function(buf) {
			return buf.length < 32 ? _isValidUTF8(buf) : isValidUTF8(buf);
		};
	} catch (e) {}
}));
// node_modules/ws/lib/receiver.js
var require_receiver = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var { Writable } = __require("stream");
	var PerMessageDeflate = require_permessage_deflate();
	var { BINARY_TYPES, EMPTY_BUFFER, kStatusCode, kWebSocket } = require_constants();
	var { concat, toArrayBuffer, unmask } = require_buffer_util();
	var { isValidStatusCode, isValidUTF8 } = require_validation();
	var FastBuffer = Buffer[Symbol.species];
	var GET_INFO = 0;
	var GET_PAYLOAD_LENGTH_16 = 1;
	var GET_PAYLOAD_LENGTH_64 = 2;
	var GET_MASK = 3;
	var GET_DATA = 4;
	var INFLATING = 5;
	var DEFER_EVENT = 6;
	/**
	* HyBi Receiver implementation.
	*
	* @extends Writable
	*/
	var Receiver = class extends Writable {
		/**
		* Creates a Receiver instance.
		*
		* @param {Object} [options] Options object
		* @param {Boolean} [options.allowSynchronousEvents=true] Specifies whether
		*     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
		*     multiple times in the same tick
		* @param {String} [options.binaryType=nodebuffer] The type for binary data
		* @param {Object} [options.extensions] An object containing the negotiated
		*     extensions
		* @param {Boolean} [options.isServer=false] Specifies whether to operate in
		*     client or server mode
		* @param {Number} [options.maxBufferedChunks=0] The maximum number of
		*     buffered data chunks
		* @param {Number} [options.maxFragments=0] The maximum number of message
		*     fragments
		* @param {Number} [options.maxPayload=0] The maximum allowed message length
		* @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
		*     not to skip UTF-8 validation for text and close messages
		*/
		constructor(options = {}) {
			super();
			this._allowSynchronousEvents = options.allowSynchronousEvents !== void 0 ? options.allowSynchronousEvents : true;
			this._binaryType = options.binaryType || BINARY_TYPES[0];
			this._extensions = options.extensions || {};
			this._isServer = !!options.isServer;
			this._maxBufferedChunks = options.maxBufferedChunks | 0;
			this._maxFragments = options.maxFragments | 0;
			this._maxPayload = options.maxPayload | 0;
			this._skipUTF8Validation = !!options.skipUTF8Validation;
			this[kWebSocket] = void 0;
			this._bufferedBytes = 0;
			this._buffers = [];
			this._headIndex = 0;
			this._compressed = false;
			this._payloadLength = 0;
			this._mask = void 0;
			this._fragmented = 0;
			this._masked = false;
			this._fin = false;
			this._opcode = 0;
			this._totalPayloadLength = 0;
			this._messageLength = 0;
			this._numFragments = 0;
			this._fragments = [];
			this._errored = false;
			this._loop = false;
			this._state = GET_INFO;
		}
		/**
		* Implements `Writable.prototype._write()`.
		*
		* @param {Buffer} chunk The chunk of data to write
		* @param {String} encoding The character encoding of `chunk`
		* @param {Function} cb Callback
		* @private
		*/
		_write(chunk, encoding, cb) {
			if (this._errored || this._opcode === 8 && this._state === GET_INFO) {
				cb();
				return;
			}
			if (this._maxBufferedChunks > 0 && this._buffers.length >= this._maxBufferedChunks) {
				cb(this.createError(RangeError, "Too many buffered chunks", false, 1008, "WS_ERR_TOO_MANY_BUFFERED_PARTS"));
				return;
			}
			this._bufferedBytes += chunk.length;
			this._buffers.push(chunk);
			this.startLoop(cb);
		}
		/**
		* Consumes `n` bytes from the buffered data.
		*
		* @param {Number} n The number of bytes to consume
		* @return {Buffer} The consumed bytes
		* @private
		*/
		consume(n) {
			this._bufferedBytes -= n;
			const head = this._buffers[this._headIndex];
			if (n === head.length) {
				this._headIndex++;
				if (!this._fin && !this._compressed && this._state === GET_DATA && head.length !== head.buffer.byteLength) {
					const dst = Buffer.allocUnsafeSlow(n);
					dst.set(head);
					return dst;
				}
				return head;
			}
			if (n < head.length) {
				this._buffers[this._headIndex] = new FastBuffer(head.buffer, head.byteOffset + n, head.length - n);
				if (!this._fin && !this._compressed && this._state === GET_DATA) {
					const dst = Buffer.allocUnsafeSlow(n);
					dst.set(new Uint8Array(head.buffer, head.byteOffset, n));
					return dst;
				}
				return new FastBuffer(head.buffer, head.byteOffset, n);
			}
			let dst;
			if (!this._fin && !this._compressed && this._state === GET_DATA) dst = Buffer.allocUnsafeSlow(n);
			else dst = Buffer.allocUnsafe(n);
			do {
				const buf = this._buffers[this._headIndex];
				const offset = dst.length - n;
				if (n >= buf.length) {
					dst.set(buf, offset);
					this._headIndex++;
				} else {
					dst.set(new Uint8Array(buf.buffer, buf.byteOffset, n), offset);
					this._buffers[this._headIndex] = new FastBuffer(buf.buffer, buf.byteOffset + n, buf.length - n);
				}
				n -= buf.length;
			} while (n > 0);
			return dst;
		}
		/**
		* Flushes already consumed buffers.
		*
		* @private
		*/
		flushConsumedBuffers() {
			if (this._headIndex === 0) return;
			this._buffers.splice(0, this._headIndex);
			this._headIndex = 0;
		}
		/**
		* Starts the parsing loop.
		*
		* @param {Function} cb Callback
		* @private
		*/
		startLoop(cb) {
			this._loop = true;
			do
				switch (this._state) {
					case GET_INFO:
						this.getInfo(cb);
						break;
					case GET_PAYLOAD_LENGTH_16:
						this.getPayloadLength16(cb);
						break;
					case GET_PAYLOAD_LENGTH_64:
						this.getPayloadLength64(cb);
						break;
					case GET_MASK:
						this.getMask();
						break;
					case GET_DATA:
						this.getData(cb);
						break;
					case INFLATING:
					case DEFER_EVENT:
						this.flushConsumedBuffers();
						this._loop = false;
						return;
				}
			while (this._loop);
			this.flushConsumedBuffers();
			if (!this._errored) cb();
		}
		/**
		* Reads the first two bytes of a frame.
		*
		* @param {Function} cb Callback
		* @private
		*/
		getInfo(cb) {
			if (this._bufferedBytes < 2) {
				this._loop = false;
				return;
			}
			let buf = this._buffers[this._headIndex];
			if (buf.length > 2) {
				this._bufferedBytes -= 2;
				this._buffers[this._headIndex] = new FastBuffer(buf.buffer, buf.byteOffset + 2, buf.length - 2);
			} else buf = this.consume(2);
			if ((buf[0] & 48) !== 0) {
				cb(this.createError(RangeError, "RSV2 and RSV3 must be clear", true, 1002, "WS_ERR_UNEXPECTED_RSV_2_3"));
				return;
			}
			const compressed = (buf[0] & 64) === 64;
			if (compressed && !this._extensions[PerMessageDeflate.extensionName]) {
				cb(this.createError(RangeError, "RSV1 must be clear", true, 1002, "WS_ERR_UNEXPECTED_RSV_1"));
				return;
			}
			this._fin = (buf[0] & 128) === 128;
			this._opcode = buf[0] & 15;
			this._payloadLength = buf[1] & 127;
			if (this._opcode === 0) {
				if (compressed) {
					cb(this.createError(RangeError, "RSV1 must be clear", true, 1002, "WS_ERR_UNEXPECTED_RSV_1"));
					return;
				}
				if (!this._fragmented) {
					cb(this.createError(RangeError, "invalid opcode 0", true, 1002, "WS_ERR_INVALID_OPCODE"));
					return;
				}
				this._opcode = this._fragmented;
			} else if (this._opcode === 1 || this._opcode === 2) {
				if (this._fragmented) {
					cb(this.createError(RangeError, `invalid opcode ${this._opcode}`, true, 1002, "WS_ERR_INVALID_OPCODE"));
					return;
				}
				this._compressed = compressed;
			} else if (this._opcode > 7 && this._opcode < 11) {
				if (!this._fin) {
					cb(this.createError(RangeError, "FIN must be set", true, 1002, "WS_ERR_EXPECTED_FIN"));
					return;
				}
				if (compressed) {
					cb(this.createError(RangeError, "RSV1 must be clear", true, 1002, "WS_ERR_UNEXPECTED_RSV_1"));
					return;
				}
				if (this._payloadLength > 125 || this._opcode === 8 && this._payloadLength === 1) {
					cb(this.createError(RangeError, `invalid payload length ${this._payloadLength}`, true, 1002, "WS_ERR_INVALID_CONTROL_PAYLOAD_LENGTH"));
					return;
				}
			} else {
				cb(this.createError(RangeError, `invalid opcode ${this._opcode}`, true, 1002, "WS_ERR_INVALID_OPCODE"));
				return;
			}
			if (!this._fin && !this._fragmented) this._fragmented = this._opcode;
			this._masked = (buf[1] & 128) === 128;
			if (this._isServer) {
				if (!this._masked) {
					cb(this.createError(RangeError, "MASK must be set", true, 1002, "WS_ERR_EXPECTED_MASK"));
					return;
				}
			} else if (this._masked) {
				cb(this.createError(RangeError, "MASK must be clear", true, 1002, "WS_ERR_UNEXPECTED_MASK"));
				return;
			}
			if (this._payloadLength === 126) this._state = GET_PAYLOAD_LENGTH_16;
			else if (this._payloadLength === 127) this._state = GET_PAYLOAD_LENGTH_64;
			else this.haveLength(cb);
		}
		/**
		* Gets extended payload length (7+16).
		*
		* @param {Function} cb Callback
		* @private
		*/
		getPayloadLength16(cb) {
			if (this._bufferedBytes < 2) {
				this._loop = false;
				return;
			}
			this._payloadLength = this.consume(2).readUInt16BE(0);
			this.haveLength(cb);
		}
		/**
		* Gets extended payload length (7+64).
		*
		* @param {Function} cb Callback
		* @private
		*/
		getPayloadLength64(cb) {
			if (this._bufferedBytes < 8) {
				this._loop = false;
				return;
			}
			const buf = this.consume(8);
			const num = buf.readUInt32BE(0);
			if (num > Math.pow(2, 21) - 1) {
				cb(this.createError(RangeError, "Unsupported WebSocket frame: payload length > 2^53 - 1", false, 1009, "WS_ERR_UNSUPPORTED_DATA_PAYLOAD_LENGTH"));
				return;
			}
			this._payloadLength = num * Math.pow(2, 32) + buf.readUInt32BE(4);
			this.haveLength(cb);
		}
		/**
		* Payload length has been read.
		*
		* @param {Function} cb Callback
		* @private
		*/
		haveLength(cb) {
			if (this._payloadLength && this._opcode < 8) {
				this._totalPayloadLength += this._payloadLength;
				if (this._totalPayloadLength > this._maxPayload && this._maxPayload > 0) {
					cb(this.createError(RangeError, "Max payload size exceeded", false, 1009, "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH"));
					return;
				}
			}
			if (this._masked) this._state = GET_MASK;
			else this._state = GET_DATA;
		}
		/**
		* Reads mask bytes.
		*
		* @private
		*/
		getMask() {
			if (this._bufferedBytes < 4) {
				this._loop = false;
				return;
			}
			this._mask = this.consume(4);
			this._state = GET_DATA;
		}
		/**
		* Reads data bytes.
		*
		* @param {Function} cb Callback
		* @private
		*/
		getData(cb) {
			let data = EMPTY_BUFFER;
			if (this._payloadLength) {
				if (this._bufferedBytes < this._payloadLength) {
					this._loop = false;
					return;
				}
				data = this.consume(this._payloadLength);
				if (this._masked && (this._mask[0] | this._mask[1] | this._mask[2] | this._mask[3]) !== 0) unmask(data, this._mask);
			}
			this._mask = void 0;
			if (this._opcode > 7) {
				this.controlMessage(data, cb);
				return;
			}
			if (this._maxFragments > 0 && ++this._numFragments > this._maxFragments) {
				cb(this.createError(RangeError, "Too many message fragments", false, 1008, "WS_ERR_TOO_MANY_BUFFERED_PARTS"));
				return;
			}
			if (this._compressed) {
				this._state = INFLATING;
				this.decompress(data, cb);
				return;
			}
			if (data.length) {
				this._messageLength = this._totalPayloadLength;
				this._fragments.push(data);
			}
			this.dataMessage(cb);
		}
		/**
		* Decompresses data.
		*
		* @param {Buffer} data Compressed data
		* @param {Function} cb Callback
		* @private
		*/
		decompress(data, cb) {
			this._extensions[PerMessageDeflate.extensionName].decompress(data, this._fin, (err, buf) => {
				if (err) return cb(err);
				if (buf.length) {
					this._messageLength += buf.length;
					if (this._messageLength > this._maxPayload && this._maxPayload > 0) {
						cb(this.createError(RangeError, "Max payload size exceeded", false, 1009, "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH"));
						return;
					}
					this._fragments.push(buf);
				}
				this.dataMessage(cb);
				if (this._state === GET_INFO) this.startLoop(cb);
			});
		}
		/**
		* Handles a data message.
		*
		* @param {Function} cb Callback
		* @private
		*/
		dataMessage(cb) {
			if (!this._fin) {
				this._state = GET_INFO;
				return;
			}
			const messageLength = this._messageLength;
			const fragments = this._fragments;
			this._totalPayloadLength = 0;
			this._messageLength = 0;
			this._fragmented = 0;
			this._numFragments = 0;
			this._fragments = [];
			if (this._opcode === 2) {
				let data;
				if (this._binaryType === "nodebuffer") data = concat(fragments, messageLength);
				else if (this._binaryType === "arraybuffer") data = toArrayBuffer(concat(fragments, messageLength));
				else if (this._binaryType === "blob") data = new Blob(fragments);
				else data = fragments;
				if (this._allowSynchronousEvents) {
					this.emit("message", data, true);
					this._state = GET_INFO;
				} else {
					this._state = DEFER_EVENT;
					setImmediate(() => {
						this.emit("message", data, true);
						this._state = GET_INFO;
						this.startLoop(cb);
					});
				}
			} else {
				const buf = concat(fragments, messageLength);
				if (!this._skipUTF8Validation && !isValidUTF8(buf)) {
					cb(this.createError(Error, "invalid UTF-8 sequence", true, 1007, "WS_ERR_INVALID_UTF8"));
					return;
				}
				if (this._state === INFLATING || this._allowSynchronousEvents) {
					this.emit("message", buf, false);
					this._state = GET_INFO;
				} else {
					this._state = DEFER_EVENT;
					setImmediate(() => {
						this.emit("message", buf, false);
						this._state = GET_INFO;
						this.startLoop(cb);
					});
				}
			}
		}
		/**
		* Handles a control message.
		*
		* @param {Buffer} data Data to handle
		* @return {(Error|RangeError|undefined)} A possible error
		* @private
		*/
		controlMessage(data, cb) {
			if (this._opcode === 8) {
				if (data.length === 0) {
					this._loop = false;
					this.emit("conclude", 1005, EMPTY_BUFFER);
					this.end();
				} else {
					const code = data.readUInt16BE(0);
					if (!isValidStatusCode(code)) {
						cb(this.createError(RangeError, `invalid status code ${code}`, true, 1002, "WS_ERR_INVALID_CLOSE_CODE"));
						return;
					}
					const buf = new FastBuffer(data.buffer, data.byteOffset + 2, data.length - 2);
					if (!this._skipUTF8Validation && !isValidUTF8(buf)) {
						cb(this.createError(Error, "invalid UTF-8 sequence", true, 1007, "WS_ERR_INVALID_UTF8"));
						return;
					}
					this._loop = false;
					this.emit("conclude", code, buf);
					this.end();
				}
				this._state = GET_INFO;
				return;
			}
			if (this._allowSynchronousEvents) {
				this.emit(this._opcode === 9 ? "ping" : "pong", data);
				this._state = GET_INFO;
			} else {
				this._state = DEFER_EVENT;
				setImmediate(() => {
					this.emit(this._opcode === 9 ? "ping" : "pong", data);
					this._state = GET_INFO;
					this.startLoop(cb);
				});
			}
		}
		/**
		* Builds an error object.
		*
		* @param {function(new:Error|RangeError)} ErrorCtor The error constructor
		* @param {String} message The error message
		* @param {Boolean} prefix Specifies whether or not to add a default prefix to
		*     `message`
		* @param {Number} statusCode The status code
		* @param {String} errorCode The exposed error code
		* @return {(Error|RangeError)} The error
		* @private
		*/
		createError(ErrorCtor, message, prefix, statusCode, errorCode) {
			this._loop = false;
			this._errored = true;
			const err = new ErrorCtor(prefix ? `Invalid WebSocket frame: ${message}` : message);
			Error.captureStackTrace(err, this.createError);
			err.code = errorCode;
			err[kStatusCode] = statusCode;
			return err;
		}
	};
	module.exports = Receiver;
}));
// node_modules/ws/lib/sender.js
var require_sender = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var { Duplex } = __require("stream");
	var { randomFillSync } = __require("crypto");
	var { types: { isUint8Array } } = __require("util");
	var PerMessageDeflate = require_permessage_deflate();
	var { EMPTY_BUFFER, kWebSocket, NOOP } = require_constants();
	var { isBlob, isValidStatusCode } = require_validation();
	var { mask: applyMask, toBuffer } = require_buffer_util();
	var kByteLength = Symbol("kByteLength");
	var maskBuffer = Buffer.alloc(4);
	var RANDOM_POOL_SIZE = 8192;
	var randomPool;
	var randomPoolPointer = RANDOM_POOL_SIZE;
	var DEFAULT = 0;
	var DEFLATING = 1;
	var GET_BLOB_DATA = 2;
	module.exports = class Sender {
		/**
		* Creates a Sender instance.
		*
		* @param {Duplex} socket The connection socket
		* @param {Object} [extensions] An object containing the negotiated extensions
		* @param {Function} [generateMask] The function used to generate the masking
		*     key
		*/
		constructor(socket, extensions, generateMask) {
			this._extensions = extensions || {};
			if (generateMask) {
				this._generateMask = generateMask;
				this._maskBuffer = Buffer.alloc(4);
			}
			this._socket = socket;
			this._firstFragment = true;
			this._compress = false;
			this._bufferedBytes = 0;
			this._queue = [];
			this._state = DEFAULT;
			this.onerror = NOOP;
			this[kWebSocket] = void 0;
		}
		/**
		* Frames a piece of data according to the HyBi WebSocket protocol.
		*
		* @param {(Buffer|String)} data The data to frame
		* @param {Object} options Options object
		* @param {Boolean} [options.fin=false] Specifies whether or not to set the
		*     FIN bit
		* @param {Function} [options.generateMask] The function used to generate the
		*     masking key
		* @param {Boolean} [options.mask=false] Specifies whether or not to mask
		*     `data`
		* @param {Buffer} [options.maskBuffer] The buffer used to store the masking
		*     key
		* @param {Number} options.opcode The opcode
		* @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
		*     modified
		* @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
		*     RSV1 bit
		* @return {(Buffer|String)[]} The framed data
		* @public
		*/
		static frame(data, options) {
			let mask;
			let merge = false;
			let offset = 2;
			let skipMasking = false;
			if (options.mask) {
				mask = options.maskBuffer || maskBuffer;
				if (options.generateMask) options.generateMask(mask);
				else {
					if (randomPoolPointer === RANDOM_POOL_SIZE) {
						/* istanbul ignore else  */
						if (randomPool === void 0) randomPool = Buffer.alloc(RANDOM_POOL_SIZE);
						randomFillSync(randomPool, 0, RANDOM_POOL_SIZE);
						randomPoolPointer = 0;
					}
					mask[0] = randomPool[randomPoolPointer++];
					mask[1] = randomPool[randomPoolPointer++];
					mask[2] = randomPool[randomPoolPointer++];
					mask[3] = randomPool[randomPoolPointer++];
				}
				skipMasking = (mask[0] | mask[1] | mask[2] | mask[3]) === 0;
				offset = 6;
			}
			let dataLength;
			if (typeof data === "string") {
				if ((!options.mask || skipMasking) && options[kByteLength] !== void 0) dataLength = options[kByteLength];
				else {
					data = Buffer.from(data);
					dataLength = data.length;
				}
			} else {
				dataLength = data.length;
				merge = options.mask && options.readOnly && !skipMasking;
			}
			let payloadLength = dataLength;
			if (dataLength >= 65536) {
				offset += 8;
				payloadLength = 127;
			} else if (dataLength > 125) {
				offset += 2;
				payloadLength = 126;
			}
			const target = Buffer.allocUnsafe(merge ? dataLength + offset : offset);
			target[0] = options.fin ? options.opcode | 128 : options.opcode;
			if (options.rsv1) target[0] |= 64;
			target[1] = payloadLength;
			if (payloadLength === 126) target.writeUInt16BE(dataLength, 2);
			else if (payloadLength === 127) {
				target[2] = target[3] = 0;
				target.writeUIntBE(dataLength, 4, 6);
			}
			if (!options.mask) return dataLength ? [target, data] : [target];
			target[1] |= 128;
			target[offset - 4] = mask[0];
			target[offset - 3] = mask[1];
			target[offset - 2] = mask[2];
			target[offset - 1] = mask[3];
			if (!dataLength) return [target];
			if (skipMasking) return [target, data];
			if (merge) {
				applyMask(data, mask, target, offset, dataLength);
				return [target];
			}
			applyMask(data, mask, data, 0, dataLength);
			return [target, data];
		}
		/**
		* Sends a close message to the other peer.
		*
		* @param {Number} [code] The status code component of the body
		* @param {(String|Buffer)} [data] The message component of the body
		* @param {Boolean} [mask=false] Specifies whether or not to mask the message
		* @param {Function} [cb] Callback
		* @public
		*/
		close(code, data, mask, cb) {
			let buf;
			if (code === void 0) buf = EMPTY_BUFFER;
			else if (typeof code !== "number" || !isValidStatusCode(code)) throw new TypeError("First argument must be a valid error code number");
			else if (data === void 0 || !data.length) {
				buf = Buffer.allocUnsafe(2);
				buf.writeUInt16BE(code, 0);
			} else {
				const length = Buffer.byteLength(data);
				if (length > 123) throw new RangeError("The message must not be greater than 123 bytes");
				buf = Buffer.allocUnsafe(2 + length);
				buf.writeUInt16BE(code, 0);
				if (typeof data === "string") buf.write(data, 2);
				else if (isUint8Array(data)) buf.set(data, 2);
				else throw new TypeError("Second argument must be a string or a Uint8Array");
			}
			const options = {
				[kByteLength]: buf.length,
				fin: true,
				generateMask: this._generateMask,
				mask,
				maskBuffer: this._maskBuffer,
				opcode: 8,
				readOnly: false,
				rsv1: false
			};
			if (this._state !== DEFAULT) this.enqueue([
				this.dispatch,
				buf,
				false,
				options,
				cb
			]);
			else this.sendFrame(Sender.frame(buf, options), cb);
		}
		/**
		* Sends a ping message to the other peer.
		*
		* @param {*} data The message to send
		* @param {Boolean} [mask=false] Specifies whether or not to mask `data`
		* @param {Function} [cb] Callback
		* @public
		*/
		ping(data, mask, cb) {
			let byteLength;
			let readOnly;
			if (typeof data === "string") {
				byteLength = Buffer.byteLength(data);
				readOnly = false;
			} else if (isBlob(data)) {
				byteLength = data.size;
				readOnly = false;
			} else {
				data = toBuffer(data);
				byteLength = data.length;
				readOnly = toBuffer.readOnly;
			}
			if (byteLength > 125) throw new RangeError("The data size must not be greater than 125 bytes");
			const options = {
				[kByteLength]: byteLength,
				fin: true,
				generateMask: this._generateMask,
				mask,
				maskBuffer: this._maskBuffer,
				opcode: 9,
				readOnly,
				rsv1: false
			};
			if (isBlob(data)) {
				if (this._state !== DEFAULT) this.enqueue([
					this.getBlobData,
					data,
					false,
					options,
					cb
				]);
				else this.getBlobData(data, false, options, cb);
			} else if (this._state !== DEFAULT) this.enqueue([
				this.dispatch,
				data,
				false,
				options,
				cb
			]);
			else this.sendFrame(Sender.frame(data, options), cb);
		}
		/**
		* Sends a pong message to the other peer.
		*
		* @param {*} data The message to send
		* @param {Boolean} [mask=false] Specifies whether or not to mask `data`
		* @param {Function} [cb] Callback
		* @public
		*/
		pong(data, mask, cb) {
			let byteLength;
			let readOnly;
			if (typeof data === "string") {
				byteLength = Buffer.byteLength(data);
				readOnly = false;
			} else if (isBlob(data)) {
				byteLength = data.size;
				readOnly = false;
			} else {
				data = toBuffer(data);
				byteLength = data.length;
				readOnly = toBuffer.readOnly;
			}
			if (byteLength > 125) throw new RangeError("The data size must not be greater than 125 bytes");
			const options = {
				[kByteLength]: byteLength,
				fin: true,
				generateMask: this._generateMask,
				mask,
				maskBuffer: this._maskBuffer,
				opcode: 10,
				readOnly,
				rsv1: false
			};
			if (isBlob(data)) {
				if (this._state !== DEFAULT) this.enqueue([
					this.getBlobData,
					data,
					false,
					options,
					cb
				]);
				else this.getBlobData(data, false, options, cb);
			} else if (this._state !== DEFAULT) this.enqueue([
				this.dispatch,
				data,
				false,
				options,
				cb
			]);
			else this.sendFrame(Sender.frame(data, options), cb);
		}
		/**
		* Sends a data message to the other peer.
		*
		* @param {*} data The message to send
		* @param {Object} options Options object
		* @param {Boolean} [options.binary=false] Specifies whether `data` is binary
		*     or text
		* @param {Boolean} [options.compress=false] Specifies whether or not to
		*     compress `data`
		* @param {Boolean} [options.fin=false] Specifies whether the fragment is the
		*     last one
		* @param {Boolean} [options.mask=false] Specifies whether or not to mask
		*     `data`
		* @param {Function} [cb] Callback
		* @public
		*/
		send(data, options, cb) {
			const perMessageDeflate = this._extensions[PerMessageDeflate.extensionName];
			let opcode = options.binary ? 2 : 1;
			let rsv1 = options.compress;
			let byteLength;
			let readOnly;
			if (typeof data === "string") {
				byteLength = Buffer.byteLength(data);
				readOnly = false;
			} else if (isBlob(data)) {
				byteLength = data.size;
				readOnly = false;
			} else {
				data = toBuffer(data);
				byteLength = data.length;
				readOnly = toBuffer.readOnly;
			}
			if (this._firstFragment) {
				this._firstFragment = false;
				if (rsv1 && perMessageDeflate && perMessageDeflate.params[perMessageDeflate._isServer ? "server_no_context_takeover" : "client_no_context_takeover"]) rsv1 = byteLength >= perMessageDeflate._threshold;
				this._compress = rsv1;
			} else {
				rsv1 = false;
				opcode = 0;
			}
			if (options.fin) this._firstFragment = true;
			const opts = {
				[kByteLength]: byteLength,
				fin: options.fin,
				generateMask: this._generateMask,
				mask: options.mask,
				maskBuffer: this._maskBuffer,
				opcode,
				readOnly,
				rsv1
			};
			if (isBlob(data)) {
				if (this._state !== DEFAULT) this.enqueue([
					this.getBlobData,
					data,
					this._compress,
					opts,
					cb
				]);
				else this.getBlobData(data, this._compress, opts, cb);
			} else if (this._state !== DEFAULT) this.enqueue([
				this.dispatch,
				data,
				this._compress,
				opts,
				cb
			]);
			else this.dispatch(data, this._compress, opts, cb);
		}
		/**
		* Gets the contents of a blob as binary data.
		*
		* @param {Blob} blob The blob
		* @param {Boolean} [compress=false] Specifies whether or not to compress
		*     the data
		* @param {Object} options Options object
		* @param {Boolean} [options.fin=false] Specifies whether or not to set the
		*     FIN bit
		* @param {Function} [options.generateMask] The function used to generate the
		*     masking key
		* @param {Boolean} [options.mask=false] Specifies whether or not to mask
		*     `data`
		* @param {Buffer} [options.maskBuffer] The buffer used to store the masking
		*     key
		* @param {Number} options.opcode The opcode
		* @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
		*     modified
		* @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
		*     RSV1 bit
		* @param {Function} [cb] Callback
		* @private
		*/
		getBlobData(blob, compress, options, cb) {
			this._bufferedBytes += options[kByteLength];
			this._state = GET_BLOB_DATA;
			blob.arrayBuffer().then((arrayBuffer) => {
				if (this._socket.destroyed) {
					const err = /* @__PURE__ */ new Error("The socket was closed while the blob was being read");
					process.nextTick(callCallbacks, this, err, cb);
					return;
				}
				this._bufferedBytes -= options[kByteLength];
				const data = toBuffer(arrayBuffer);
				if (!compress) {
					this._state = DEFAULT;
					this.sendFrame(Sender.frame(data, options), cb);
					this.dequeue();
				} else this.dispatch(data, compress, options, cb);
			}).catch((err) => {
				process.nextTick(onError, this, err, cb);
			});
		}
		/**
		* Dispatches a message.
		*
		* @param {(Buffer|String)} data The message to send
		* @param {Boolean} [compress=false] Specifies whether or not to compress
		*     `data`
		* @param {Object} options Options object
		* @param {Boolean} [options.fin=false] Specifies whether or not to set the
		*     FIN bit
		* @param {Function} [options.generateMask] The function used to generate the
		*     masking key
		* @param {Boolean} [options.mask=false] Specifies whether or not to mask
		*     `data`
		* @param {Buffer} [options.maskBuffer] The buffer used to store the masking
		*     key
		* @param {Number} options.opcode The opcode
		* @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
		*     modified
		* @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
		*     RSV1 bit
		* @param {Function} [cb] Callback
		* @private
		*/
		dispatch(data, compress, options, cb) {
			if (!compress) {
				this.sendFrame(Sender.frame(data, options), cb);
				return;
			}
			const perMessageDeflate = this._extensions[PerMessageDeflate.extensionName];
			this._bufferedBytes += options[kByteLength];
			this._state = DEFLATING;
			perMessageDeflate.compress(data, options.fin, (_, buf) => {
				if (this._socket.destroyed) {
					const err = /* @__PURE__ */ new Error("The socket was closed while data was being compressed");
					callCallbacks(this, err, cb);
					return;
				}
				this._bufferedBytes -= options[kByteLength];
				this._state = DEFAULT;
				options.readOnly = false;
				this.sendFrame(Sender.frame(buf, options), cb);
				this.dequeue();
			});
		}
		/**
		* Executes queued send operations.
		*
		* @private
		*/
		dequeue() {
			while (this._state === DEFAULT && this._queue.length) {
				const params = this._queue.shift();
				this._bufferedBytes -= params[3][kByteLength];
				Reflect.apply(params[0], this, params.slice(1));
			}
		}
		/**
		* Enqueues a send operation.
		*
		* @param {Array} params Send operation parameters.
		* @private
		*/
		enqueue(params) {
			this._bufferedBytes += params[3][kByteLength];
			this._queue.push(params);
		}
		/**
		* Sends a frame.
		*
		* @param {(Buffer | String)[]} list The frame to send
		* @param {Function} [cb] Callback
		* @private
		*/
		sendFrame(list, cb) {
			if (list.length === 2) {
				this._socket.cork();
				this._socket.write(list[0]);
				this._socket.write(list[1], cb);
				this._socket.uncork();
			} else this._socket.write(list[0], cb);
		}
	};
	/**
	* Calls queued callbacks with an error.
	*
	* @param {Sender} sender The `Sender` instance
	* @param {Error} err The error to call the callbacks with
	* @param {Function} [cb] The first callback
	* @private
	*/
	function callCallbacks(sender, err, cb) {
		if (typeof cb === "function") cb(err);
		for (let i = 0; i < sender._queue.length; i++) {
			const params = sender._queue[i];
			const callback = params[params.length - 1];
			if (typeof callback === "function") callback(err);
		}
	}
	/**
	* Handles a `Sender` error.
	*
	* @param {Sender} sender The `Sender` instance
	* @param {Error} err The error
	* @param {Function} [cb] The first pending callback
	* @private
	*/
	function onError(sender, err, cb) {
		callCallbacks(sender, err, cb);
		sender.onerror(err);
	}
}));
// node_modules/ws/lib/event-target.js
var require_event_target = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var { kForOnEventAttribute, kListener } = require_constants();
	var kCode = Symbol("kCode");
	var kData = Symbol("kData");
	var kError = Symbol("kError");
	var kMessage = Symbol("kMessage");
	var kReason = Symbol("kReason");
	var kTarget = Symbol("kTarget");
	var kType = Symbol("kType");
	var kWasClean = Symbol("kWasClean");
	/**
	* Class representing an event.
	*/
	var Event = class {
		/**
		* Create a new `Event`.
		*
		* @param {String} type The name of the event
		* @throws {TypeError} If the `type` argument is not specified
		*/
		constructor(type) {
			this[kTarget] = null;
			this[kType] = type;
		}
		/**
		* @type {*}
		*/
		get target() {
			return this[kTarget];
		}
		/**
		* @type {String}
		*/
		get type() {
			return this[kType];
		}
	};
	Object.defineProperty(Event.prototype, "target", { enumerable: true });
	Object.defineProperty(Event.prototype, "type", { enumerable: true });
	/**
	* Class representing a close event.
	*
	* @extends Event
	*/
	var CloseEvent = class extends Event {
		/**
		* Create a new `CloseEvent`.
		*
		* @param {String} type The name of the event
		* @param {Object} [options] A dictionary object that allows for setting
		*     attributes via object members of the same name
		* @param {Number} [options.code=0] The status code explaining why the
		*     connection was closed
		* @param {String} [options.reason=''] A human-readable string explaining why
		*     the connection was closed
		* @param {Boolean} [options.wasClean=false] Indicates whether or not the
		*     connection was cleanly closed
		*/
		constructor(type, options = {}) {
			super(type);
			this[kCode] = options.code === void 0 ? 0 : options.code;
			this[kReason] = options.reason === void 0 ? "" : options.reason;
			this[kWasClean] = options.wasClean === void 0 ? false : options.wasClean;
		}
		/**
		* @type {Number}
		*/
		get code() {
			return this[kCode];
		}
		/**
		* @type {String}
		*/
		get reason() {
			return this[kReason];
		}
		/**
		* @type {Boolean}
		*/
		get wasClean() {
			return this[kWasClean];
		}
	};
	Object.defineProperty(CloseEvent.prototype, "code", { enumerable: true });
	Object.defineProperty(CloseEvent.prototype, "reason", { enumerable: true });
	Object.defineProperty(CloseEvent.prototype, "wasClean", { enumerable: true });
	/**
	* Class representing an error event.
	*
	* @extends Event
	*/
	var ErrorEvent = class extends Event {
		/**
		* Create a new `ErrorEvent`.
		*
		* @param {String} type The name of the event
		* @param {Object} [options] A dictionary object that allows for setting
		*     attributes via object members of the same name
		* @param {*} [options.error=null] The error that generated this event
		* @param {String} [options.message=''] The error message
		*/
		constructor(type, options = {}) {
			super(type);
			this[kError] = options.error === void 0 ? null : options.error;
			this[kMessage] = options.message === void 0 ? "" : options.message;
		}
		/**
		* @type {*}
		*/
		get error() {
			return this[kError];
		}
		/**
		* @type {String}
		*/
		get message() {
			return this[kMessage];
		}
	};
	Object.defineProperty(ErrorEvent.prototype, "error", { enumerable: true });
	Object.defineProperty(ErrorEvent.prototype, "message", { enumerable: true });
	/**
	* Class representing a message event.
	*
	* @extends Event
	*/
	var MessageEvent = class extends Event {
		/**
		* Create a new `MessageEvent`.
		*
		* @param {String} type The name of the event
		* @param {Object} [options] A dictionary object that allows for setting
		*     attributes via object members of the same name
		* @param {*} [options.data=null] The message content
		*/
		constructor(type, options = {}) {
			super(type);
			this[kData] = options.data === void 0 ? null : options.data;
		}
		/**
		* @type {*}
		*/
		get data() {
			return this[kData];
		}
	};
	Object.defineProperty(MessageEvent.prototype, "data", { enumerable: true });
	module.exports = {
		CloseEvent,
		ErrorEvent,
		Event,
		EventTarget: {
			/**
			* Register an event listener.
			*
			* @param {String} type A string representing the event type to listen for
			* @param {(Function|Object)} handler The listener to add
			* @param {Object} [options] An options object specifies characteristics about
			*     the event listener
			* @param {Boolean} [options.once=false] A `Boolean` indicating that the
			*     listener should be invoked at most once after being added. If `true`,
			*     the listener would be automatically removed when invoked.
			* @public
			*/
			addEventListener(type, handler, options = {}) {
				for (const listener of this.listeners(type)) if (!options[kForOnEventAttribute] && listener[kListener] === handler && !listener[kForOnEventAttribute]) return;
				let wrapper;
				if (type === "message") wrapper = function onMessage(data, isBinary) {
					const event = new MessageEvent("message", { data: isBinary ? data : data.toString() });
					event[kTarget] = this;
					callListener(handler, this, event);
				};
				else if (type === "close") wrapper = function onClose(code, message) {
					const event = new CloseEvent("close", {
						code,
						reason: message.toString(),
						wasClean: this._closeFrameReceived && this._closeFrameSent
					});
					event[kTarget] = this;
					callListener(handler, this, event);
				};
				else if (type === "error") wrapper = function onError(error) {
					const event = new ErrorEvent("error", {
						error,
						message: error.message
					});
					event[kTarget] = this;
					callListener(handler, this, event);
				};
				else if (type === "open") wrapper = function onOpen() {
					const event = new Event("open");
					event[kTarget] = this;
					callListener(handler, this, event);
				};
				else return;
				wrapper[kForOnEventAttribute] = !!options[kForOnEventAttribute];
				wrapper[kListener] = handler;
				if (options.once) this.once(type, wrapper);
				else this.on(type, wrapper);
			},
			/**
			* Remove an event listener.
			*
			* @param {String} type A string representing the event type to remove
			* @param {(Function|Object)} handler The listener to remove
			* @public
			*/
			removeEventListener(type, handler) {
				for (const listener of this.listeners(type)) if (listener[kListener] === handler && !listener[kForOnEventAttribute]) {
					this.removeListener(type, listener);
					break;
				}
			}
		},
		MessageEvent
	};
	/**
	* Call an event listener
	*
	* @param {(Function|Object)} listener The listener to call
	* @param {*} thisArg The value to use as `this`` when calling the listener
	* @param {Event} event The event to pass to the listener
	* @private
	*/
	function callListener(listener, thisArg, event) {
		if (typeof listener === "object" && listener.handleEvent) listener.handleEvent.call(listener, event);
		else listener.call(thisArg, event);
	}
}));
// node_modules/ws/lib/extension.js
var require_extension = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var { tokenChars } = require_validation();
	/**
	* Adds an offer to the map of extension offers or a parameter to the map of
	* parameters.
	*
	* @param {Object} dest The map of extension offers or parameters
	* @param {String} name The extension or parameter name
	* @param {(Object|Boolean|String)} elem The extension parameters or the
	*     parameter value
	* @private
	*/
	function push(dest, name, elem) {
		if (dest[name] === void 0) dest[name] = [elem];
		else dest[name].push(elem);
	}
	/**
	* Parses the `Sec-WebSocket-Extensions` header into an object.
	*
	* @param {String} header The field value of the header
	* @return {Object} The parsed object
	* @public
	*/
	function parse(header) {
		const offers = Object.create(null);
		let params = Object.create(null);
		let mustUnescape = false;
		let isEscaping = false;
		let inQuotes = false;
		let extensionName;
		let paramName;
		let start = -1;
		let code = -1;
		let end = -1;
		let i = 0;
		for (; i < header.length; i++) {
			code = header.charCodeAt(i);
			if (extensionName === void 0) {
				if (end === -1 && tokenChars[code] === 1) {
					if (start === -1) start = i;
				} else if (i !== 0 && (code === 32 || code === 9)) {
					if (end === -1 && start !== -1) end = i;
				} else if (code === 59 || code === 44) {
					if (start === -1) throw new SyntaxError(`Unexpected character at index ${i}`);
					if (end === -1) end = i;
					const name = header.slice(start, end);
					if (code === 44) {
						push(offers, name, params);
						params = Object.create(null);
					} else extensionName = name;
					start = end = -1;
				} else throw new SyntaxError(`Unexpected character at index ${i}`);
			} else if (paramName === void 0) {
				if (end === -1 && tokenChars[code] === 1) {
					if (start === -1) start = i;
				} else if (code === 32 || code === 9) {
					if (end === -1 && start !== -1) end = i;
				} else if (code === 59 || code === 44) {
					if (start === -1) throw new SyntaxError(`Unexpected character at index ${i}`);
					if (end === -1) end = i;
					push(params, header.slice(start, end), true);
					if (code === 44) {
						push(offers, extensionName, params);
						params = Object.create(null);
						extensionName = void 0;
					}
					start = end = -1;
				} else if (code === 61 && start !== -1 && end === -1) {
					paramName = header.slice(start, i);
					start = end = -1;
				} else throw new SyntaxError(`Unexpected character at index ${i}`);
			} else if (isEscaping) {
				if (tokenChars[code] !== 1) throw new SyntaxError(`Unexpected character at index ${i}`);
				if (start === -1) start = i;
				else if (!mustUnescape) mustUnescape = true;
				isEscaping = false;
			} else if (inQuotes) {
				if (tokenChars[code] === 1) {
					if (start === -1) start = i;
				} else if (code === 34 && start !== -1) {
					inQuotes = false;
					end = i;
				} else if (code === 92) isEscaping = true;
				else throw new SyntaxError(`Unexpected character at index ${i}`);
			} else if (code === 34 && header.charCodeAt(i - 1) === 61) inQuotes = true;
			else if (end === -1 && tokenChars[code] === 1) {
				if (start === -1) start = i;
			} else if (start !== -1 && (code === 32 || code === 9)) {
				if (end === -1) end = i;
			} else if (code === 59 || code === 44) {
				if (start === -1) throw new SyntaxError(`Unexpected character at index ${i}`);
				if (end === -1) end = i;
				let value = header.slice(start, end);
				if (mustUnescape) {
					value = value.replace(/\\/g, "");
					mustUnescape = false;
				}
				push(params, paramName, value);
				if (code === 44) {
					push(offers, extensionName, params);
					params = Object.create(null);
					extensionName = void 0;
				}
				paramName = void 0;
				start = end = -1;
			} else throw new SyntaxError(`Unexpected character at index ${i}`);
		}
		if (start === -1 || inQuotes || code === 32 || code === 9) throw new SyntaxError("Unexpected end of input");
		if (end === -1) end = i;
		const token = header.slice(start, end);
		if (extensionName === void 0) push(offers, token, params);
		else {
			if (paramName === void 0) push(params, token, true);
			else if (mustUnescape) push(params, paramName, token.replace(/\\/g, ""));
			else push(params, paramName, token);
			push(offers, extensionName, params);
		}
		return offers;
	}
	/**
	* Builds the `Sec-WebSocket-Extensions` header field value.
	*
	* @param {Object} extensions The map of extensions and parameters to format
	* @return {String} A string representing the given object
	* @public
	*/
	function format(extensions) {
		return Object.keys(extensions).map((extension) => {
			let configurations = extensions[extension];
			if (!Array.isArray(configurations)) configurations = [configurations];
			return configurations.map((params) => {
				return [extension].concat(Object.keys(params).map((k) => {
					let values = params[k];
					if (!Array.isArray(values)) values = [values];
					return values.map((v) => v === true ? k : `${k}=${v}`).join("; ");
				})).join("; ");
			}).join(", ");
		}).join(", ");
	}
	module.exports = {
		format,
		parse
	};
}));
// node_modules/ws/lib/websocket.js
var require_websocket = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var EventEmitter = __require("events");
	var https = __require("https");
	var http = __require("http");
	var net = __require("net");
	var querystring = __require("querystring");
	var tls = __require("tls");
	var { randomBytes, createHash } = __require("crypto");
	var { Duplex, Readable } = __require("stream");
	var { URL } = __require("url");
	var PerMessageDeflate = require_permessage_deflate();
	var Receiver = require_receiver();
	var Sender = require_sender();
	var { isBlob } = require_validation();
	var { BINARY_TYPES, CLOSE_TIMEOUT, EMPTY_BUFFER, GUID, kForOnEventAttribute, kListener, kStatusCode, kWebSocket, NOOP } = require_constants();
	var { EventTarget: { addEventListener, removeEventListener } } = require_event_target();
	var { format, parse } = require_extension();
	var { toBuffer } = require_buffer_util();
	var kAborted = Symbol("kAborted");
	var protocolVersions = [8, 13];
	var readyStates = [
		"CONNECTING",
		"OPEN",
		"CLOSING",
		"CLOSED"
	];
	var subprotocolRegex = /^[!#$%&'*+\-.0-9A-Z^_`|a-z~]+$/;
	/**
	* Class representing a WebSocket.
	*
	* @extends EventEmitter
	*/
	var WebSocket = class WebSocket extends EventEmitter {
		/**
		* Create a new `WebSocket`.
		*
		* @param {(String|URL)} address The URL to which to connect
		* @param {(String|String[])} [protocols] The subprotocols
		* @param {Object} [options] Connection options
		*/
		constructor(address, protocols, options) {
			super();
			this._binaryType = BINARY_TYPES[0];
			this._closeCode = 1006;
			this._closeFrameReceived = false;
			this._closeFrameSent = false;
			this._closeMessage = EMPTY_BUFFER;
			this._closeTimer = null;
			this._errorEmitted = false;
			this._extensions = {};
			this._paused = false;
			this._protocol = "";
			this._readyState = WebSocket.CONNECTING;
			this._receiver = null;
			this._sender = null;
			this._socket = null;
			if (address !== null) {
				this._bufferedAmount = 0;
				this._isServer = false;
				this._redirects = 0;
				if (protocols === void 0) {
					if (!options || options.protocols === void 0) protocols = [];
					else if (Array.isArray(options.protocols)) protocols = options.protocols;
					else protocols = [options.protocols];
				} else if (!Array.isArray(protocols)) {
					if (typeof protocols === "object" && protocols !== null) {
						options = protocols;
						if (options.protocols === void 0) protocols = [];
						else if (Array.isArray(options.protocols)) protocols = options.protocols;
						else protocols = [options.protocols];
					} else protocols = [protocols];
				}
				options = initAsClient(this, address, protocols, options);
			} else this._isServer = true;
			if (options.autoPong) {
				this._autoPong = true;
				this._autoPongComplete = () => autoPongComplete(this);
				this._pendingAutoPongs = 0;
				this._maxPendingAutoPongs = options.maxPendingAutoPongs | 0;
			}
			this._closeTimeout = options.closeTimeout;
		}
		/**
		* For historical reasons, the custom "nodebuffer" type is used by the default
		* instead of "blob".
		*
		* @type {String}
		*/
		get binaryType() {
			return this._binaryType;
		}
		set binaryType(type) {
			if (!BINARY_TYPES.includes(type)) return;
			this._binaryType = type;
			if (this._receiver) this._receiver._binaryType = type;
		}
		/**
		* @type {Number}
		*/
		get bufferedAmount() {
			if (!this._socket) return this._bufferedAmount;
			return this._socket._writableState.length + this._sender._bufferedBytes;
		}
		/**
		* @type {String}
		*/
		get extensions() {
			return Object.keys(this._extensions).join();
		}
		/**
		* @type {Boolean}
		*/
		get isPaused() {
			return this._paused;
		}
		/**
		* @type {Function}
		*/
		/* istanbul ignore next */
		get onclose() {
			return null;
		}
		/**
		* @type {Function}
		*/
		/* istanbul ignore next */
		get onerror() {
			return null;
		}
		/**
		* @type {Function}
		*/
		/* istanbul ignore next */
		get onopen() {
			return null;
		}
		/**
		* @type {Function}
		*/
		/* istanbul ignore next */
		get onmessage() {
			return null;
		}
		/**
		* @type {String}
		*/
		get protocol() {
			return this._protocol;
		}
		/**
		* @type {Number}
		*/
		get readyState() {
			return this._readyState;
		}
		/**
		* @type {String}
		*/
		get url() {
			return this._url;
		}
		/**
		* Set up the socket and the internal resources.
		*
		* @param {Duplex} socket The network socket between the server and client
		* @param {Buffer} head The first packet of the upgraded stream
		* @param {Object} options Options object
		* @param {Boolean} [options.allowSynchronousEvents=false] Specifies whether
		*     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
		*     multiple times in the same tick
		* @param {Function} [options.generateMask] The function used to generate the
		*     masking key
		* @param {Number} [options.maxBufferedChunks=0] The maximum number of
		*     buffered data chunks
		* @param {Number} [options.maxFragments=0] The maximum number of message
		*     fragments
		* @param {Number} [options.maxPayload=0] The maximum allowed message size
		* @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
		*     not to skip UTF-8 validation for text and close messages
		* @private
		*/
		setSocket(socket, head, options) {
			const receiver = new Receiver({
				allowSynchronousEvents: options.allowSynchronousEvents,
				binaryType: this.binaryType,
				extensions: this._extensions,
				isServer: this._isServer,
				maxBufferedChunks: options.maxBufferedChunks,
				maxFragments: options.maxFragments,
				maxPayload: options.maxPayload,
				skipUTF8Validation: options.skipUTF8Validation
			});
			const sender = new Sender(socket, this._extensions, options.generateMask);
			this._receiver = receiver;
			this._sender = sender;
			this._socket = socket;
			receiver[kWebSocket] = this;
			sender[kWebSocket] = this;
			socket[kWebSocket] = this;
			receiver.on("conclude", receiverOnConclude);
			receiver.on("drain", receiverOnDrain);
			receiver.on("error", receiverOnError);
			receiver.on("message", receiverOnMessage);
			receiver.on("ping", receiverOnPing);
			receiver.on("pong", receiverOnPong);
			sender.onerror = senderOnError;
			if (socket.setTimeout) socket.setTimeout(0);
			if (socket.setNoDelay) socket.setNoDelay();
			if (head.length > 0) socket.unshift(head);
			socket.on("close", socketOnClose);
			socket.on("data", socketOnData);
			socket.on("end", socketOnEnd);
			socket.on("error", socketOnError);
			this._readyState = WebSocket.OPEN;
			this.emit("open");
		}
		/**
		* Emit the `'close'` event.
		*
		* @private
		*/
		emitClose() {
			if (!this._socket) {
				this._readyState = WebSocket.CLOSED;
				this.emit("close", this._closeCode, this._closeMessage);
				return;
			}
			if (this._extensions[PerMessageDeflate.extensionName]) this._extensions[PerMessageDeflate.extensionName].cleanup();
			this._receiver.removeAllListeners();
			this._readyState = WebSocket.CLOSED;
			this.emit("close", this._closeCode, this._closeMessage);
		}
		/**
		* Start a closing handshake.
		*
		*          +----------+   +-----------+   +----------+
		*     - - -|ws.close()|-->|close frame|-->|ws.close()|- - -
		*    |     +----------+   +-----------+   +----------+     |
		*          +----------+   +-----------+         |
		* CLOSING  |ws.close()|<--|close frame|<--+-----+       CLOSING
		*          +----------+   +-----------+   |
		*    |           |                        |   +---+        |
		*                +------------------------+-->|fin| - - - -
		*    |         +---+                      |   +---+
		*     - - - - -|fin|<---------------------+
		*              +---+
		*
		* @param {Number} [code] Status code explaining why the connection is closing
		* @param {(String|Buffer)} [data] The reason why the connection is
		*     closing
		* @public
		*/
		close(code, data) {
			if (this.readyState === WebSocket.CLOSED) return;
			if (this.readyState === WebSocket.CONNECTING) {
				abortHandshake(this, this._req, "WebSocket was closed before the connection was established");
				return;
			}
			if (this.readyState === WebSocket.CLOSING) {
				if (this._closeFrameSent && (this._closeFrameReceived || this._receiver._writableState.errorEmitted)) this._socket.end();
				return;
			}
			this._sender.close(code, data, !this._isServer, (err) => {
				if (err) return;
				this._closeFrameSent = true;
				if (this._closeFrameReceived || this._receiver._writableState.errorEmitted) this._socket.end();
			});
			this._readyState = WebSocket.CLOSING;
			setCloseTimer(this);
		}
		/**
		* Pause the socket.
		*
		* @public
		*/
		pause() {
			if (this.readyState === WebSocket.CONNECTING || this.readyState === WebSocket.CLOSED) return;
			this._paused = true;
			this._socket.pause();
		}
		/**
		* Send a ping.
		*
		* @param {*} [data] The data to send
		* @param {Boolean} [mask] Indicates whether or not to mask `data`
		* @param {Function} [cb] Callback which is executed when the ping is sent
		* @public
		*/
		ping(data, mask, cb) {
			if (this.readyState === WebSocket.CONNECTING) throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
			if (typeof data === "function") {
				cb = data;
				data = mask = void 0;
			} else if (typeof mask === "function") {
				cb = mask;
				mask = void 0;
			}
			if (typeof data === "number") data = data.toString();
			if (this.readyState !== WebSocket.OPEN) {
				sendAfterClose(this, data, cb);
				return;
			}
			if (mask === void 0) mask = !this._isServer;
			this._sender.ping(data || EMPTY_BUFFER, mask, cb);
		}
		/**
		* Send a pong.
		*
		* @param {*} [data] The data to send
		* @param {Boolean} [mask] Indicates whether or not to mask `data`
		* @param {Function} [cb] Callback which is executed when the pong is sent
		* @public
		*/
		pong(data, mask, cb) {
			if (this.readyState === WebSocket.CONNECTING) throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
			if (typeof data === "function") {
				cb = data;
				data = mask = void 0;
			} else if (typeof mask === "function") {
				cb = mask;
				mask = void 0;
			}
			if (typeof data === "number") data = data.toString();
			if (this.readyState !== WebSocket.OPEN) {
				sendAfterClose(this, data, cb);
				return;
			}
			if (mask === void 0) mask = !this._isServer;
			this._sender.pong(data || EMPTY_BUFFER, mask, cb);
		}
		/**
		* Resume the socket.
		*
		* @public
		*/
		resume() {
			if (this.readyState === WebSocket.CONNECTING || this.readyState === WebSocket.CLOSED) return;
			this._paused = false;
			if (!this._receiver._writableState.needDrain) this._socket.resume();
		}
		/**
		* Send a data message.
		*
		* @param {*} data The message to send
		* @param {Object} [options] Options object
		* @param {Boolean} [options.binary] Specifies whether `data` is binary or
		*     text
		* @param {Boolean} [options.compress] Specifies whether or not to compress
		*     `data`
		* @param {Boolean} [options.fin=true] Specifies whether the fragment is the
		*     last one
		* @param {Boolean} [options.mask] Specifies whether or not to mask `data`
		* @param {Function} [cb] Callback which is executed when data is written out
		* @public
		*/
		send(data, options, cb) {
			if (this.readyState === WebSocket.CONNECTING) throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
			if (typeof options === "function") {
				cb = options;
				options = {};
			}
			if (typeof data === "number") data = data.toString();
			if (this.readyState !== WebSocket.OPEN) {
				sendAfterClose(this, data, cb);
				return;
			}
			const opts = {
				binary: typeof data !== "string",
				mask: !this._isServer,
				compress: true,
				fin: true,
				...options
			};
			if (!this._extensions[PerMessageDeflate.extensionName]) opts.compress = false;
			this._sender.send(data || EMPTY_BUFFER, opts, cb);
		}
		/**
		* Forcibly close the connection.
		*
		* @public
		*/
		terminate() {
			if (this.readyState === WebSocket.CLOSED) return;
			if (this.readyState === WebSocket.CONNECTING) {
				abortHandshake(this, this._req, "WebSocket was closed before the connection was established");
				return;
			}
			if (this._socket) {
				this._readyState = WebSocket.CLOSING;
				this._socket.destroy();
			}
		}
	};
	/**
	* @constant {Number} CONNECTING
	* @memberof WebSocket
	*/
	Object.defineProperty(WebSocket, "CONNECTING", {
		enumerable: true,
		value: readyStates.indexOf("CONNECTING")
	});
	/**
	* @constant {Number} CONNECTING
	* @memberof WebSocket.prototype
	*/
	Object.defineProperty(WebSocket.prototype, "CONNECTING", {
		enumerable: true,
		value: readyStates.indexOf("CONNECTING")
	});
	/**
	* @constant {Number} OPEN
	* @memberof WebSocket
	*/
	Object.defineProperty(WebSocket, "OPEN", {
		enumerable: true,
		value: readyStates.indexOf("OPEN")
	});
	/**
	* @constant {Number} OPEN
	* @memberof WebSocket.prototype
	*/
	Object.defineProperty(WebSocket.prototype, "OPEN", {
		enumerable: true,
		value: readyStates.indexOf("OPEN")
	});
	/**
	* @constant {Number} CLOSING
	* @memberof WebSocket
	*/
	Object.defineProperty(WebSocket, "CLOSING", {
		enumerable: true,
		value: readyStates.indexOf("CLOSING")
	});
	/**
	* @constant {Number} CLOSING
	* @memberof WebSocket.prototype
	*/
	Object.defineProperty(WebSocket.prototype, "CLOSING", {
		enumerable: true,
		value: readyStates.indexOf("CLOSING")
	});
	/**
	* @constant {Number} CLOSED
	* @memberof WebSocket
	*/
	Object.defineProperty(WebSocket, "CLOSED", {
		enumerable: true,
		value: readyStates.indexOf("CLOSED")
	});
	/**
	* @constant {Number} CLOSED
	* @memberof WebSocket.prototype
	*/
	Object.defineProperty(WebSocket.prototype, "CLOSED", {
		enumerable: true,
		value: readyStates.indexOf("CLOSED")
	});
	[
		"binaryType",
		"bufferedAmount",
		"extensions",
		"isPaused",
		"protocol",
		"readyState",
		"url"
	].forEach((property) => {
		Object.defineProperty(WebSocket.prototype, property, { enumerable: true });
	});
	[
		"open",
		"error",
		"close",
		"message"
	].forEach((method) => {
		Object.defineProperty(WebSocket.prototype, `on${method}`, {
			enumerable: true,
			get() {
				for (const listener of this.listeners(method)) if (listener[kForOnEventAttribute]) return listener[kListener];
				return null;
			},
			set(handler) {
				for (const listener of this.listeners(method)) if (listener[kForOnEventAttribute]) {
					this.removeListener(method, listener);
					break;
				}
				if (typeof handler !== "function") return;
				this.addEventListener(method, handler, { [kForOnEventAttribute]: true });
			}
		});
	});
	WebSocket.prototype.addEventListener = addEventListener;
	WebSocket.prototype.removeEventListener = removeEventListener;
	module.exports = WebSocket;
	/**
	* Initialize a WebSocket client.
	*
	* @param {WebSocket} websocket The client to initialize
	* @param {(String|URL)} address The URL to which to connect
	* @param {Array} protocols The subprotocols
	* @param {Object} [options] Connection options
	* @param {Boolean} [options.allowSynchronousEvents=true] Specifies whether any
	*     of the `'message'`, `'ping'`, and `'pong'` events can be emitted multiple
	*     times in the same tick
	* @param {Boolean} [options.autoPong=true] Specifies whether or not to
	*     automatically send a pong in response to a ping
	* @param {Number} [options.closeTimeout=30000] Duration in milliseconds to wait
	*     for the closing handshake to finish after `websocket.close()` is called
	* @param {Function} [options.finishRequest] A function which can be used to
	*     customize the headers of each http request before it is sent
	* @param {Boolean} [options.followRedirects=false] Whether or not to follow
	*     redirects
	* @param {Function} [options.generateMask] The function used to generate the
	*     masking key
	* @param {Number} [options.handshakeTimeout] Timeout in milliseconds for the
	*     handshake request
	* @param {Number} [options.maxBufferedChunks=262144] The maximum number of
	*     buffered data chunks
	* @param {Number} [options.maxFragments=16384] The maximum number of message
	*     fragments
	* @param {Number} [options.maxPayload=104857600] The maximum allowed message
	*     size
	* @param {Number} [options.maxPendingAutoPongs=60] The maximum number of
	*     pending automatic pongs
	* @param {Number} [options.maxRedirects=10] The maximum number of redirects
	*     allowed
	* @param {String} [options.origin] Value of the `Origin` or
	*     `Sec-WebSocket-Origin` header
	* @param {(Boolean|Object)} [options.perMessageDeflate=true] Enable/disable
	*     permessage-deflate
	* @param {Number} [options.protocolVersion=13] Value of the
	*     `Sec-WebSocket-Version` header
	* @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
	*     not to skip UTF-8 validation for text and close messages
	* @return {Object} The resolved options object used for initialization
	* @private
	*/
	function initAsClient(websocket, address, protocols, options) {
		const opts = {
			allowSynchronousEvents: true,
			autoPong: true,
			closeTimeout: CLOSE_TIMEOUT,
			protocolVersion: protocolVersions[1],
			maxBufferedChunks: 262144,
			maxFragments: 16384,
			maxPayload: 0x6400000,
			maxPendingAutoPongs: 60,
			skipUTF8Validation: false,
			perMessageDeflate: true,
			followRedirects: false,
			maxRedirects: 10,
			...options,
			socketPath: void 0,
			hostname: void 0,
			protocol: void 0,
			protocols: void 0,
			timeout: void 0,
			method: "GET",
			host: void 0,
			path: void 0,
			port: void 0
		};
		if (!protocolVersions.includes(opts.protocolVersion)) throw new RangeError(`Unsupported protocol version: ${opts.protocolVersion} (supported versions: ${protocolVersions.join(", ")})`);
		let parsedUrl;
		if (address instanceof URL) parsedUrl = address;
		else try {
			parsedUrl = new URL(address);
		} catch {
			throw new SyntaxError(`Invalid URL: ${address}`);
		}
		if (parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:") {
			parsedUrl = new URL(parsedUrl);
			parsedUrl.protocol = parsedUrl.protocol === "http:" ? "ws:" : "wss:";
		}
		websocket._url = parsedUrl.href;
		const isSecure = parsedUrl.protocol === "wss:";
		const isIpcUrl = parsedUrl.protocol === "ws+unix:";
		let invalidUrlMessage;
		if (parsedUrl.protocol !== "ws:" && !isSecure && !isIpcUrl) invalidUrlMessage = "The URL's protocol must be one of \"ws:\", \"wss:\", \"http:\", \"https:\", or \"ws+unix:\"";
		else if (isIpcUrl && !parsedUrl.pathname) invalidUrlMessage = "The URL's pathname is empty";
		else if (parsedUrl.hash) invalidUrlMessage = "The URL contains a fragment identifier";
		if (invalidUrlMessage) {
			const err = new SyntaxError(invalidUrlMessage);
			if (websocket._redirects === 0) throw err;
			else {
				emitErrorAndClose(websocket, err);
				return;
			}
		}
		const defaultPort = isSecure ? 443 : 80;
		const key = randomBytes(16).toString("base64");
		const request = isSecure ? https.request : http.request;
		const protocolSet = /* @__PURE__ */ new Set();
		let perMessageDeflate;
		opts.createConnection = opts.createConnection || (isSecure ? tlsConnect : netConnect);
		opts.defaultPort = opts.defaultPort || defaultPort;
		opts.port = parsedUrl.port || defaultPort;
		opts.host = parsedUrl.hostname.startsWith("[") ? parsedUrl.hostname.slice(1, -1) : parsedUrl.hostname;
		opts.headers = {
			...opts.headers,
			"Sec-WebSocket-Version": opts.protocolVersion,
			"Sec-WebSocket-Key": key,
			Connection: "Upgrade",
			Upgrade: "websocket"
		};
		opts.path = parsedUrl.pathname + parsedUrl.search;
		opts.timeout = opts.handshakeTimeout;
		if (opts.perMessageDeflate) {
			perMessageDeflate = new PerMessageDeflate({
				...opts.perMessageDeflate,
				isServer: false,
				maxPayload: opts.maxPayload
			});
			opts.headers["Sec-WebSocket-Extensions"] = format({ [PerMessageDeflate.extensionName]: perMessageDeflate.offer() });
		}
		if (protocols.length) {
			for (const protocol of protocols) {
				if (typeof protocol !== "string" || !subprotocolRegex.test(protocol) || protocolSet.has(protocol)) throw new SyntaxError("An invalid or duplicated subprotocol was specified");
				protocolSet.add(protocol);
			}
			opts.headers["Sec-WebSocket-Protocol"] = protocols.join(",");
		}
		if (opts.origin) {
			if (opts.protocolVersion < 13) opts.headers["Sec-WebSocket-Origin"] = opts.origin;
			else opts.headers.Origin = opts.origin;
		}
		if (parsedUrl.username || parsedUrl.password) opts.auth = `${querystring.unescape(parsedUrl.username)}:${querystring.unescape(parsedUrl.password)}`;
		if (isIpcUrl) {
			const i = opts.path.indexOf(":");
			if (i === -1) {
				opts.socketPath = opts.path;
				opts.path = "";
			} else {
				opts.socketPath = opts.path.slice(0, i);
				opts.path = opts.path.slice(i + 1);
			}
		}
		let req;
		if (opts.followRedirects) {
			if (websocket._redirects === 0) {
				websocket._originalIpc = isIpcUrl;
				websocket._originalSecure = isSecure;
				websocket._originalHostOrSocketPath = isIpcUrl ? opts.socketPath : parsedUrl.host;
				const headers = options && options.headers;
				options = {
					...options,
					headers: {}
				};
				if (headers) for (const [key, value] of Object.entries(headers)) options.headers[key.toLowerCase()] = value;
			} else if (websocket.listenerCount("redirect") === 0) {
				const isSameHost = isIpcUrl ? websocket._originalIpc ? opts.socketPath === websocket._originalHostOrSocketPath : false : websocket._originalIpc ? false : parsedUrl.host === websocket._originalHostOrSocketPath;
				if (!isSameHost || websocket._originalSecure && !isSecure) {
					delete opts.headers.authorization;
					delete opts.headers.cookie;
					if (!isSameHost) delete opts.headers.host;
					opts.auth = void 0;
				}
			}
			if (opts.auth && !options.headers.authorization) options.headers.authorization = "Basic " + Buffer.from(opts.auth).toString("base64");
			try {
				req = websocket._req = request(opts);
			} catch (err) {
				if (websocket._redirects === 0) throw err;
				emitErrorAndClose(websocket, err);
				return;
			}
			if (websocket._redirects) websocket.emit("redirect", websocket.url, req);
		} else req = websocket._req = request(opts);
		if (opts.timeout) req.on("timeout", () => {
			abortHandshake(websocket, req, "Opening handshake has timed out");
		});
		req.on("error", (err) => {
			if (req === null || req[kAborted]) return;
			req = websocket._req = null;
			emitErrorAndClose(websocket, err);
		});
		req.on("information", (info) => {
			if (req[kAborted]) return;
			abortHandshake(websocket, req, `Unexpected server response: ${info.statusCode}`);
		});
		req.on("response", (res) => {
			if (req[kAborted]) return;
			const location = res.headers.location;
			const statusCode = res.statusCode;
			if (location && opts.followRedirects && statusCode >= 300 && statusCode < 400) {
				if (++websocket._redirects > opts.maxRedirects) {
					abortHandshake(websocket, req, "Maximum redirects exceeded");
					return;
				}
				req.abort();
				let addr;
				try {
					addr = new URL(location, address);
				} catch (e) {
					emitErrorAndClose(websocket, /* @__PURE__ */ new SyntaxError(`Invalid URL: ${location}`));
					return;
				}
				initAsClient(websocket, addr, protocols, options);
			} else if (!websocket.emit("unexpected-response", req, res)) abortHandshake(websocket, req, `Unexpected server response: ${res.statusCode}`);
		});
		req.on("upgrade", (res, socket, head) => {
			if (req[kAborted]) return;
			websocket.emit("upgrade", res);
			if (websocket.readyState !== WebSocket.CONNECTING) return;
			req = websocket._req = null;
			const upgrade = res.headers.upgrade;
			if (upgrade === void 0 || upgrade.toLowerCase() !== "websocket") {
				abortHandshake(websocket, socket, "Invalid Upgrade header");
				return;
			}
			const digest = createHash("sha1").update(key + GUID).digest("base64");
			if (res.headers["sec-websocket-accept"] !== digest) {
				abortHandshake(websocket, socket, "Invalid Sec-WebSocket-Accept header");
				return;
			}
			const serverProt = res.headers["sec-websocket-protocol"];
			let protError;
			if (serverProt !== void 0) {
				if (!protocolSet.size) protError = "Server sent a subprotocol but none was requested";
				else if (!protocolSet.has(serverProt)) protError = "Server sent an invalid subprotocol";
			} else if (protocolSet.size) protError = "Server sent no subprotocol";
			if (protError) {
				abortHandshake(websocket, socket, protError);
				return;
			}
			if (serverProt) websocket._protocol = serverProt;
			const secWebSocketExtensions = res.headers["sec-websocket-extensions"];
			if (secWebSocketExtensions !== void 0) {
				if (!perMessageDeflate) {
					abortHandshake(websocket, socket, "Server sent a Sec-WebSocket-Extensions header but no extension was requested");
					return;
				}
				let extensions;
				try {
					extensions = parse(secWebSocketExtensions);
				} catch (err) {
					abortHandshake(websocket, socket, "Invalid Sec-WebSocket-Extensions header");
					return;
				}
				const extensionNames = Object.keys(extensions);
				if (extensionNames.length !== 1 || extensionNames[0] !== PerMessageDeflate.extensionName) {
					abortHandshake(websocket, socket, "Server indicated an extension that was not requested");
					return;
				}
				try {
					perMessageDeflate.accept(extensions[PerMessageDeflate.extensionName]);
				} catch (err) {
					abortHandshake(websocket, socket, "Invalid Sec-WebSocket-Extensions header");
					return;
				}
				websocket._extensions[PerMessageDeflate.extensionName] = perMessageDeflate;
			}
			websocket.setSocket(socket, head, {
				allowSynchronousEvents: opts.allowSynchronousEvents,
				generateMask: opts.generateMask,
				maxBufferedChunks: opts.maxBufferedChunks,
				maxFragments: opts.maxFragments,
				maxPayload: opts.maxPayload,
				skipUTF8Validation: opts.skipUTF8Validation
			});
		});
		if (opts.finishRequest) opts.finishRequest(req, websocket);
		else req.end();
		return opts;
	}
	/**
	* Emit the `'error'` and `'close'` events.
	*
	* @param {WebSocket} websocket The WebSocket instance
	* @param {Error} err The error to emit
	* @private
	*/
	function emitErrorAndClose(websocket, err) {
		websocket._readyState = WebSocket.CLOSING;
		websocket._errorEmitted = true;
		websocket.emit("error", err);
		websocket.emitClose();
	}
	/**
	* Create a `net.Socket` and initiate a connection.
	*
	* @param {Object} options Connection options
	* @return {net.Socket} The newly created socket used to start the connection
	* @private
	*/
	function netConnect(options) {
		options.path = options.socketPath;
		return net.connect(options);
	}
	/**
	* Create a `tls.TLSSocket` and initiate a connection.
	*
	* @param {Object} options Connection options
	* @return {tls.TLSSocket} The newly created socket used to start the connection
	* @private
	*/
	function tlsConnect(options) {
		options.path = void 0;
		if (!options.servername && options.servername !== "") options.servername = net.isIP(options.host) ? "" : options.host;
		return tls.connect(options);
	}
	/**
	* Abort the handshake and emit an error.
	*
	* @param {WebSocket} websocket The WebSocket instance
	* @param {(http.ClientRequest|net.Socket|tls.Socket)} stream The request to
	*     abort or the socket to destroy
	* @param {String} message The error message
	* @private
	*/
	function abortHandshake(websocket, stream, message) {
		websocket._readyState = WebSocket.CLOSING;
		const err = new Error(message);
		Error.captureStackTrace(err, abortHandshake);
		if (stream.setHeader) {
			stream[kAborted] = true;
			stream.abort();
			if (stream.socket && !stream.socket.destroyed) stream.socket.destroy();
			process.nextTick(emitErrorAndClose, websocket, err);
		} else {
			stream.destroy(err);
			stream.once("error", websocket.emit.bind(websocket, "error"));
			stream.once("close", websocket.emitClose.bind(websocket));
		}
	}
	/**
	* Handle cases where the `ping()`, `pong()`, or `send()` methods are called
	* when the `readyState` attribute is `CLOSING` or `CLOSED`.
	*
	* @param {WebSocket} websocket The WebSocket instance
	* @param {*} [data] The data to send
	* @param {Function} [cb] Callback
	* @private
	*/
	function sendAfterClose(websocket, data, cb) {
		if (data) {
			const length = isBlob(data) ? data.size : toBuffer(data).length;
			if (websocket._socket) websocket._sender._bufferedBytes += length;
			else websocket._bufferedAmount += length;
		}
		if (cb) {
			const err = /* @__PURE__ */ new Error(`WebSocket is not open: readyState ${websocket.readyState} (${readyStates[websocket.readyState]})`);
			process.nextTick(cb, err);
		}
	}
	/**
	* The listener of the `Receiver` `'conclude'` event.
	*
	* @param {Number} code The status code
	* @param {Buffer} reason The reason for closing
	* @private
	*/
	function receiverOnConclude(code, reason) {
		const websocket = this[kWebSocket];
		websocket._closeFrameReceived = true;
		websocket._closeCode = code;
		if (reason.length === 0) websocket._closeMessage = EMPTY_BUFFER;
		else {
			websocket._closeMessage = Buffer.allocUnsafeSlow(reason.length);
			websocket._closeMessage.set(reason);
		}
		if (websocket._socket[kWebSocket] === void 0) return;
		websocket._socket.removeListener("data", socketOnData);
		process.nextTick(resume, websocket._socket);
		if (code === 1005) websocket.close();
		else websocket.close(code, reason);
	}
	/**
	* The listener of the `Receiver` `'drain'` event.
	*
	* @private
	*/
	function receiverOnDrain() {
		const websocket = this[kWebSocket];
		if (!websocket.isPaused) websocket._socket.resume();
	}
	/**
	* The listener of the `Receiver` `'error'` event.
	*
	* @param {(RangeError|Error)} err The emitted error
	* @private
	*/
	function receiverOnError(err) {
		const websocket = this[kWebSocket];
		if (websocket._socket[kWebSocket] !== void 0) {
			websocket._socket.removeListener("data", socketOnData);
			process.nextTick(resume, websocket._socket);
			websocket.close(err[kStatusCode]);
		}
		if (!websocket._errorEmitted) {
			websocket._errorEmitted = true;
			websocket.emit("error", err);
		}
	}
	/**
	* The listener of the `Receiver` `'finish'` event.
	*
	* @private
	*/
	function receiverOnFinish() {
		this[kWebSocket].emitClose();
	}
	/**
	* The listener of the `Receiver` `'message'` event.
	*
	* @param {Buffer|ArrayBuffer|Buffer[])} data The message
	* @param {Boolean} isBinary Specifies whether the message is binary or not
	* @private
	*/
	function receiverOnMessage(data, isBinary) {
		this[kWebSocket].emit("message", data, isBinary);
	}
	/**
	* The listener of the `Receiver` `'ping'` event.
	*
	* @param {Buffer} data The data included in the ping frame
	* @private
	*/
	function receiverOnPing(data) {
		const websocket = this[kWebSocket];
		if (websocket._autoPong && websocket.readyState === WebSocket.OPEN) {
			if (websocket._maxPendingAutoPongs > 0 && websocket._pendingAutoPongs >= websocket._maxPendingAutoPongs) websocket.terminate();
			else {
				websocket._pendingAutoPongs++;
				websocket.pong(data, !this._isServer, websocket._autoPongComplete);
			}
		}
		websocket.emit("ping", data);
	}
	/**
	* The callback for automatic pong responses.
	*
	* @param {WebSocket} websocket The WebSocket instance
	* @private
	*/
	function autoPongComplete(websocket) {
		websocket._pendingAutoPongs--;
	}
	/**
	* The listener of the `Receiver` `'pong'` event.
	*
	* @param {Buffer} data The data included in the pong frame
	* @private
	*/
	function receiverOnPong(data) {
		this[kWebSocket].emit("pong", data);
	}
	/**
	* Resume a readable stream
	*
	* @param {Readable} stream The readable stream
	* @private
	*/
	function resume(stream) {
		stream.resume();
	}
	/**
	* The `Sender` error event handler.
	*
	* @param {Error} err The error
	* @private
	*/
	function senderOnError(err) {
		const websocket = this[kWebSocket];
		if (websocket.readyState === WebSocket.CLOSED) return;
		if (websocket.readyState === WebSocket.OPEN) {
			websocket._readyState = WebSocket.CLOSING;
			setCloseTimer(websocket);
		}
		this._socket.end();
		if (!websocket._errorEmitted) {
			websocket._errorEmitted = true;
			websocket.emit("error", err);
		}
	}
	/**
	* Set a timer to destroy the underlying raw socket of a WebSocket.
	*
	* @param {WebSocket} websocket The WebSocket instance
	* @private
	*/
	function setCloseTimer(websocket) {
		websocket._closeTimer = setTimeout(websocket._socket.destroy.bind(websocket._socket), websocket._closeTimeout);
	}
	/**
	* The listener of the socket `'close'` event.
	*
	* @private
	*/
	function socketOnClose() {
		const websocket = this[kWebSocket];
		this.removeListener("close", socketOnClose);
		this.removeListener("data", socketOnData);
		this.removeListener("end", socketOnEnd);
		websocket._readyState = WebSocket.CLOSING;
		if (!this._readableState.endEmitted && !websocket._closeFrameReceived && !websocket._receiver._writableState.errorEmitted && this._readableState.length !== 0) {
			const chunk = this.read(this._readableState.length);
			websocket._receiver.write(chunk);
		}
		websocket._receiver.end();
		this[kWebSocket] = void 0;
		clearTimeout(websocket._closeTimer);
		if (websocket._receiver._writableState.finished || websocket._receiver._writableState.errorEmitted) websocket.emitClose();
		else {
			websocket._receiver.on("error", receiverOnFinish);
			websocket._receiver.on("finish", receiverOnFinish);
		}
	}
	/**
	* The listener of the socket `'data'` event.
	*
	* @param {Buffer} chunk A chunk of data
	* @private
	*/
	function socketOnData(chunk) {
		if (!this[kWebSocket]._receiver.write(chunk)) this.pause();
	}
	/**
	* The listener of the socket `'end'` event.
	*
	* @private
	*/
	function socketOnEnd() {
		const websocket = this[kWebSocket];
		websocket._readyState = WebSocket.CLOSING;
		websocket._receiver.end();
		this.end();
	}
	/**
	* The listener of the socket `'error'` event.
	*
	* @private
	*/
	function socketOnError() {
		const websocket = this[kWebSocket];
		this.removeListener("error", socketOnError);
		this.on("error", NOOP);
		if (websocket) {
			websocket._readyState = WebSocket.CLOSING;
			this.destroy();
		}
	}
}));
// node_modules/ws/lib/stream.js
var require_stream = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	require_websocket();
	var { Duplex } = __require("stream");
	/**
	* Emits the `'close'` event on a stream.
	*
	* @param {Duplex} stream The stream.
	* @private
	*/
	function emitClose(stream) {
		stream.emit("close");
	}
	/**
	* The listener of the `'end'` event.
	*
	* @private
	*/
	function duplexOnEnd() {
		if (!this.destroyed && this._writableState.finished) this.destroy();
	}
	/**
	* The listener of the `'error'` event.
	*
	* @param {Error} err The error
	* @private
	*/
	function duplexOnError(err) {
		this.removeListener("error", duplexOnError);
		this.destroy();
		if (this.listenerCount("error") === 0) this.emit("error", err);
	}
	/**
	* Wraps a `WebSocket` in a duplex stream.
	*
	* @param {WebSocket} ws The `WebSocket` to wrap
	* @param {Object} [options] The options for the `Duplex` constructor
	* @return {Duplex} The duplex stream
	* @public
	*/
	function createWebSocketStream(ws, options) {
		let terminateOnDestroy = true;
		const duplex = new Duplex({
			...options,
			autoDestroy: false,
			emitClose: false,
			objectMode: false,
			writableObjectMode: false
		});
		ws.on("message", function message(msg, isBinary) {
			const data = !isBinary && duplex._readableState.objectMode ? msg.toString() : msg;
			if (!duplex.push(data)) ws.pause();
		});
		ws.once("error", function error(err) {
			if (duplex.destroyed) return;
			terminateOnDestroy = false;
			duplex.destroy(err);
		});
		ws.once("close", function close() {
			if (duplex.destroyed) return;
			duplex.push(null);
		});
		duplex._destroy = function(err, callback) {
			if (ws.readyState === ws.CLOSED) {
				callback(err);
				process.nextTick(emitClose, duplex);
				return;
			}
			let called = false;
			ws.once("error", function error(err) {
				called = true;
				callback(err);
			});
			ws.once("close", function close() {
				if (!called) callback(err);
				process.nextTick(emitClose, duplex);
			});
			if (terminateOnDestroy) ws.terminate();
		};
		duplex._final = function(callback) {
			if (ws.readyState === ws.CONNECTING) {
				ws.once("open", function open() {
					duplex._final(callback);
				});
				return;
			}
			if (ws._socket === null) return;
			if (ws._socket._writableState.finished) {
				callback();
				if (duplex._readableState.endEmitted) duplex.destroy();
			} else {
				ws._socket.once("finish", function finish() {
					callback();
				});
				ws.close();
			}
		};
		duplex._read = function() {
			if (ws.isPaused) ws.resume();
		};
		duplex._write = function(chunk, encoding, callback) {
			if (ws.readyState === ws.CONNECTING) {
				ws.once("open", function open() {
					duplex._write(chunk, encoding, callback);
				});
				return;
			}
			ws.send(chunk, callback);
		};
		duplex.on("end", duplexOnEnd);
		duplex.on("error", duplexOnError);
		return duplex;
	}
	module.exports = createWebSocketStream;
}));
// node_modules/ws/lib/subprotocol.js
var require_subprotocol = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var { tokenChars } = require_validation();
	/**
	* Parses the `Sec-WebSocket-Protocol` header into a set of subprotocol names.
	*
	* @param {String} header The field value of the header
	* @return {Set} The subprotocol names
	* @public
	*/
	function parse(header) {
		const protocols = /* @__PURE__ */ new Set();
		let start = -1;
		let end = -1;
		let i = 0;
		for (; i < header.length; i++) {
			const code = header.charCodeAt(i);
			if (end === -1 && tokenChars[code] === 1) {
				if (start === -1) start = i;
			} else if (i !== 0 && (code === 32 || code === 9)) {
				if (end === -1 && start !== -1) end = i;
			} else if (code === 44) {
				if (start === -1) throw new SyntaxError(`Unexpected character at index ${i}`);
				if (end === -1) end = i;
				const protocol = header.slice(start, end);
				if (protocols.has(protocol)) throw new SyntaxError(`The "${protocol}" subprotocol is duplicated`);
				protocols.add(protocol);
				start = end = -1;
			} else throw new SyntaxError(`Unexpected character at index ${i}`);
		}
		if (start === -1 || end !== -1) throw new SyntaxError("Unexpected end of input");
		const protocol = header.slice(start, i);
		if (protocols.has(protocol)) throw new SyntaxError(`The "${protocol}" subprotocol is duplicated`);
		protocols.add(protocol);
		return protocols;
	}
	module.exports = { parse };
}));
// node_modules/ws/lib/websocket-server.js
var require_websocket_server = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var EventEmitter = __require("events");
	var http = __require("http");
	var { Duplex } = __require("stream");
	var { createHash } = __require("crypto");
	var extension = require_extension();
	var PerMessageDeflate = require_permessage_deflate();
	var subprotocol = require_subprotocol();
	var WebSocket = require_websocket();
	var { CLOSE_TIMEOUT, GUID, kWebSocket } = require_constants();
	var keyRegex = /^[+/0-9A-Za-z]{22}==$/;
	var RUNNING = 0;
	var CLOSING = 1;
	var CLOSED = 2;
	/**
	* Class representing a WebSocket server.
	*
	* @extends EventEmitter
	*/
	var WebSocketServer = class extends EventEmitter {
		/**
		* Create a `WebSocketServer` instance.
		*
		* @param {Object} options Configuration options
		* @param {Boolean} [options.allowSynchronousEvents=true] Specifies whether
		*     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
		*     multiple times in the same tick
		* @param {Boolean} [options.autoPong=true] Specifies whether or not to
		*     automatically send a pong in response to a ping
		* @param {Number} [options.backlog=511] The maximum length of the queue of
		*     pending connections
		* @param {Boolean} [options.clientTracking=true] Specifies whether or not to
		*     track clients
		* @param {Number} [options.closeTimeout=30000] Duration in milliseconds to
		*     wait for the closing handshake to finish after `websocket.close()` is
		*     called
		* @param {Function} [options.handleProtocols] A hook to handle protocols
		* @param {String} [options.host] The hostname where to bind the server
		* @param {Number} [options.maxBufferedChunks=262144] The maximum number of
		*     buffered data chunks
		* @param {Number} [options.maxFragments=16384] The maximum number of message
		*     fragments
		* @param {Number} [options.maxPayload=104857600] The maximum allowed message
		*     size
		* @param {Number} [options.maxPendingAutoPongs=60] The maximum number of
		*     pending automatic pongs
		* @param {Boolean} [options.noServer=false] Enable no server mode
		* @param {String} [options.path] Accept only connections matching this path
		* @param {(Boolean|Object)} [options.perMessageDeflate=false] Enable/disable
		*     permessage-deflate
		* @param {Number} [options.port] The port where to bind the server
		* @param {(http.Server|https.Server)} [options.server] A pre-created HTTP/S
		*     server to use
		* @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
		*     not to skip UTF-8 validation for text and close messages
		* @param {Function} [options.verifyClient] A hook to reject connections
		* @param {Function} [options.WebSocket=WebSocket] Specifies the `WebSocket`
		*     class to use. It must be the `WebSocket` class or class that extends it
		* @param {Function} [callback] A listener for the `listening` event
		*/
		constructor(options, callback) {
			super();
			options = {
				allowSynchronousEvents: true,
				autoPong: true,
				maxBufferedChunks: 262144,
				maxFragments: 16384,
				maxPayload: 0x6400000,
				maxPendingAutoPongs: 60,
				skipUTF8Validation: false,
				perMessageDeflate: false,
				handleProtocols: null,
				clientTracking: true,
				closeTimeout: CLOSE_TIMEOUT,
				verifyClient: null,
				noServer: false,
				backlog: null,
				server: null,
				host: null,
				path: null,
				port: null,
				WebSocket,
				...options
			};
			if (options.port == null && !options.server && !options.noServer || options.port != null && (options.server || options.noServer) || options.server && options.noServer) throw new TypeError("One and only one of the \"port\", \"server\", or \"noServer\" options must be specified");
			if (options.port != null) {
				this._server = http.createServer((req, res) => {
					const body = http.STATUS_CODES[426];
					res.writeHead(426, {
						Connection: "Upgrade",
						"Content-Length": body.length,
						"Content-Type": "text/plain",
						Upgrade: "websocket"
					});
					res.end(body);
				});
				this._server.listen(options.port, options.host, options.backlog, callback);
			} else if (options.server) this._server = options.server;
			if (this._server) {
				const emitConnection = this.emit.bind(this, "connection");
				this._removeListeners = addListeners(this._server, {
					listening: this.emit.bind(this, "listening"),
					error: this.emit.bind(this, "error"),
					upgrade: (req, socket, head) => {
						this.handleUpgrade(req, socket, head, emitConnection);
					}
				});
			}
			if (options.perMessageDeflate === true) options.perMessageDeflate = {};
			if (options.clientTracking) {
				this.clients = /* @__PURE__ */ new Set();
				this._shouldEmitClose = false;
			}
			this.options = options;
			this._state = RUNNING;
		}
		/**
		* Returns the bound address, the address family name, and port of the server
		* as reported by the operating system if listening on an IP socket.
		* If the server is listening on a pipe or UNIX domain socket, the name is
		* returned as a string.
		*
		* @return {(Object|String|null)} The address of the server
		* @public
		*/
		address() {
			if (this.options.noServer) throw new Error("The server is operating in \"noServer\" mode");
			if (!this._server) return null;
			return this._server.address();
		}
		/**
		* Stop the server from accepting new connections and emit the `'close'` event
		* when all existing connections are closed.
		*
		* @param {Function} [cb] A one-time listener for the `'close'` event
		* @public
		*/
		close(cb) {
			if (this._state === CLOSED) {
				if (cb) this.once("close", () => {
					cb(/* @__PURE__ */ new Error("The server is not running"));
				});
				process.nextTick(emitClose, this);
				return;
			}
			if (cb) this.once("close", cb);
			if (this._state === CLOSING) return;
			this._state = CLOSING;
			if (this.options.noServer || this.options.server) {
				if (this._server) {
					this._removeListeners();
					this._removeListeners = this._server = null;
				}
				if (this.clients) {
					if (!this.clients.size) process.nextTick(emitClose, this);
					else this._shouldEmitClose = true;
				} else process.nextTick(emitClose, this);
			} else {
				const server = this._server;
				this._removeListeners();
				this._removeListeners = this._server = null;
				server.close(() => {
					emitClose(this);
				});
			}
		}
		/**
		* See if a given request should be handled by this server instance.
		*
		* @param {http.IncomingMessage} req Request object to inspect
		* @return {Boolean} `true` if the request is valid, else `false`
		* @public
		*/
		shouldHandle(req) {
			if (this.options.path) {
				const index = req.url.indexOf("?");
				if ((index !== -1 ? req.url.slice(0, index) : req.url) !== this.options.path) return false;
			}
			return true;
		}
		/**
		* Handle a HTTP Upgrade request.
		*
		* @param {http.IncomingMessage} req The request object
		* @param {Duplex} socket The network socket between the server and client
		* @param {Buffer} head The first packet of the upgraded stream
		* @param {Function} cb Callback
		* @public
		*/
		handleUpgrade(req, socket, head, cb) {
			socket.on("error", socketOnError);
			const key = req.headers["sec-websocket-key"];
			const upgrade = req.headers.upgrade;
			const version = req.headers["sec-websocket-version"];
			if (req.method !== "GET") {
				abortHandshakeOrEmitwsClientError(this, req, socket, 405, "Invalid HTTP method", { Allow: "GET" });
				return;
			}
			if (upgrade === void 0 || upgrade.toLowerCase() !== "websocket") {
				abortHandshakeOrEmitwsClientError(this, req, socket, 400, "Invalid Upgrade header");
				return;
			}
			if (key === void 0 || !keyRegex.test(key)) {
				abortHandshakeOrEmitwsClientError(this, req, socket, 400, "Missing or invalid Sec-WebSocket-Key header");
				return;
			}
			if (version !== "13" && version !== "8") {
				abortHandshakeOrEmitwsClientError(this, req, socket, 400, "Missing or invalid Sec-WebSocket-Version header", { "Sec-WebSocket-Version": "13, 8" });
				return;
			}
			if (!this.shouldHandle(req)) {
				abortHandshake(socket, 400);
				return;
			}
			const secWebSocketProtocol = req.headers["sec-websocket-protocol"];
			let protocols = /* @__PURE__ */ new Set();
			if (secWebSocketProtocol !== void 0) try {
				protocols = subprotocol.parse(secWebSocketProtocol);
			} catch (err) {
				abortHandshakeOrEmitwsClientError(this, req, socket, 400, "Invalid Sec-WebSocket-Protocol header");
				return;
			}
			const secWebSocketExtensions = req.headers["sec-websocket-extensions"];
			const extensions = {};
			if (this.options.perMessageDeflate && secWebSocketExtensions !== void 0) {
				const perMessageDeflate = new PerMessageDeflate({
					...this.options.perMessageDeflate,
					isServer: true,
					maxPayload: this.options.maxPayload
				});
				try {
					const offers = extension.parse(secWebSocketExtensions);
					if (offers[PerMessageDeflate.extensionName]) {
						perMessageDeflate.accept(offers[PerMessageDeflate.extensionName]);
						extensions[PerMessageDeflate.extensionName] = perMessageDeflate;
					}
				} catch (err) {
					abortHandshakeOrEmitwsClientError(this, req, socket, 400, "Invalid or unacceptable Sec-WebSocket-Extensions header");
					return;
				}
			}
			if (this.options.verifyClient) {
				const info = {
					origin: req.headers[`${version === "8" ? "sec-websocket-origin" : "origin"}`],
					secure: !!(req.socket.authorized || req.socket.encrypted),
					req
				};
				if (this.options.verifyClient.length === 2) {
					this.options.verifyClient(info, (verified, code, message, headers) => {
						if (!verified) return abortHandshake(socket, code || 401, message, headers);
						this.completeUpgrade(extensions, key, protocols, req, socket, head, cb);
					});
					return;
				}
				if (!this.options.verifyClient(info)) return abortHandshake(socket, 401);
			}
			this.completeUpgrade(extensions, key, protocols, req, socket, head, cb);
		}
		/**
		* Upgrade the connection to WebSocket.
		*
		* @param {Object} extensions The accepted extensions
		* @param {String} key The value of the `Sec-WebSocket-Key` header
		* @param {Set} protocols The subprotocols
		* @param {http.IncomingMessage} req The request object
		* @param {Duplex} socket The network socket between the server and client
		* @param {Buffer} head The first packet of the upgraded stream
		* @param {Function} cb Callback
		* @throws {Error} If called more than once with the same socket
		* @private
		*/
		completeUpgrade(extensions, key, protocols, req, socket, head, cb) {
			if (!socket.readable || !socket.writable) return socket.destroy();
			if (socket[kWebSocket]) throw new Error("server.handleUpgrade() was called more than once with the same socket, possibly due to a misconfiguration");
			if (this._state > RUNNING) return abortHandshake(socket, 503);
			const headers = [
				"HTTP/1.1 101 Switching Protocols",
				"Upgrade: websocket",
				"Connection: Upgrade",
				`Sec-WebSocket-Accept: ${createHash("sha1").update(key + GUID).digest("base64")}`
			];
			const ws = new this.options.WebSocket(null, void 0, this.options);
			if (protocols.size) {
				const protocol = this.options.handleProtocols ? this.options.handleProtocols(protocols, req) : protocols.values().next().value;
				if (protocol) {
					headers.push(`Sec-WebSocket-Protocol: ${protocol}`);
					ws._protocol = protocol;
				}
			}
			if (extensions[PerMessageDeflate.extensionName]) {
				const params = extensions[PerMessageDeflate.extensionName].params;
				const value = extension.format({ [PerMessageDeflate.extensionName]: [params] });
				headers.push(`Sec-WebSocket-Extensions: ${value}`);
				ws._extensions = extensions;
			}
			this.emit("headers", headers, req);
			socket.write(headers.concat("\r\n").join("\r\n"));
			socket.removeListener("error", socketOnError);
			ws.setSocket(socket, head, {
				allowSynchronousEvents: this.options.allowSynchronousEvents,
				maxBufferedChunks: this.options.maxBufferedChunks,
				maxFragments: this.options.maxFragments,
				maxPayload: this.options.maxPayload,
				skipUTF8Validation: this.options.skipUTF8Validation
			});
			if (this.clients) {
				this.clients.add(ws);
				ws.on("close", () => {
					this.clients.delete(ws);
					if (this._shouldEmitClose && !this.clients.size) process.nextTick(emitClose, this);
				});
			}
			cb(ws, req);
		}
	};
	module.exports = WebSocketServer;
	/**
	* Add event listeners on an `EventEmitter` using a map of <event, listener>
	* pairs.
	*
	* @param {EventEmitter} server The event emitter
	* @param {Object.<String, Function>} map The listeners to add
	* @return {Function} A function that will remove the added listeners when
	*     called
	* @private
	*/
	function addListeners(server, map) {
		for (const event of Object.keys(map)) server.on(event, map[event]);
		return function removeListeners() {
			for (const event of Object.keys(map)) server.removeListener(event, map[event]);
		};
	}
	/**
	* Emit a `'close'` event on an `EventEmitter`.
	*
	* @param {EventEmitter} server The event emitter
	* @private
	*/
	function emitClose(server) {
		server._state = CLOSED;
		server.emit("close");
	}
	/**
	* Handle socket errors.
	*
	* @private
	*/
	function socketOnError() {
		this.destroy();
	}
	/**
	* Close the connection when preconditions are not fulfilled.
	*
	* @param {Duplex} socket The socket of the upgrade request
	* @param {Number} code The HTTP response status code
	* @param {String} [message] The HTTP response body
	* @param {Object} [headers] Additional HTTP response headers
	* @private
	*/
	function abortHandshake(socket, code, message, headers) {
		message = message || http.STATUS_CODES[code];
		headers = {
			Connection: "close",
			"Content-Type": "text/html",
			"Content-Length": Buffer.byteLength(message),
			...headers
		};
		socket.once("finish", socket.destroy);
		socket.end(`HTTP/1.1 ${code} ${http.STATUS_CODES[code]}\r\n` + Object.keys(headers).map((h) => `${h}: ${headers[h]}`).join("\r\n") + "\r\n\r\n" + message);
	}
	/**
	* Emit a `'wsClientError'` event on a `WebSocketServer` if there is at least
	* one listener for it, otherwise call `abortHandshake()`.
	*
	* @param {WebSocketServer} server The WebSocket server
	* @param {http.IncomingMessage} req The request object
	* @param {Duplex} socket The socket of the upgrade request
	* @param {Number} code The HTTP response status code
	* @param {String} message The HTTP response body
	* @param {Object} [headers] The HTTP response headers
	* @private
	*/
	function abortHandshakeOrEmitwsClientError(server, req, socket, code, message, headers) {
		if (server.listenerCount("wsClientError")) {
			const err = new Error(message);
			Error.captureStackTrace(err, abortHandshakeOrEmitwsClientError);
			server.emit("wsClientError", err, socket, req);
		} else abortHandshake(socket, code, message, headers);
	}
}));
require_stream();
require_extension();
require_permessage_deflate();
require_receiver();
require_sender();
require_subprotocol();
require_websocket();
var import_websocket_server = /* @__PURE__ */ __toESM(require_websocket_server(), 1);
/** Makes any input a name that fits the screen. */
function normalizeCallsign(input) {
	const cleaned = input.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
	return Array.from(cleaned).slice(0, 16).join("").trim() || "Operator";
}
// src/shared/net/decode.ts
var DecodeError = class extends Error {
	constructor(expected) {
		super(`Expected ${expected}`);
		this.name = "DecodeError";
	}
};
var bool = (input) => {
	if (typeof input !== "boolean") throw new DecodeError("a boolean");
	return input;
};
/** Finite, and within limits that no honest value exceeds. */
function num(min, max) {
	return (input) => {
		if (typeof input !== "number" || !(input >= min && input <= max)) throw new DecodeError(`a number from ${min} to ${max}`);
		return input;
	};
}
function text(maxLength) {
	return (input) => {
		if (typeof input !== "string" || input.length > maxLength) throw new DecodeError("a short text");
		return input;
	};
}
function oneOf(options) {
	return (input) => {
		const found = options.find((option) => option === input);
		if (found === void 0) throw new DecodeError(options.join(" or "));
		return found;
	};
}
function nullable(decoder) {
	return (input) => input === null ? null : decoder(input);
}
function list(decoder, maxLength) {
	return (input) => {
		if (!Array.isArray(input) || input.length > maxLength) throw new DecodeError("a short list");
		return input.map((entry) => decoder(entry));
	};
}
/** Drops whatever the shape does not mention. */
function object(shape) {
	const fields = Object.entries(shape);
	return (input) => {
		if (!isObject(input)) throw new DecodeError("an object");
		return Object.fromEntries(fields.map(([key, decoder]) => [key, decoder(input[key])]));
	};
}
/** One of several objects, told apart by their `type`. */
function tagged(variants) {
	const decoders = new Map(Object.entries(variants).map(([type, shape]) => [type, object({
		...shape,
		type: oneOf([type])
	})]));
	return (input) => {
		const type = isObject(input) ? input["type"] : void 0;
		const decoder = typeof type === "string" ? decoders.get(type) : void 0;
		if (!decoder) throw new DecodeError("a known type");
		return decoder(input);
	};
}
/** @returns `undefined` for anything that is not valid. */
function decodeText(decoder, input) {
	try {
		return decoder(JSON.parse(input));
	} catch (error) {
		if (error instanceof DecodeError || error instanceof SyntaxError) return void 0;
		throw error;
	}
}
function isObject(input) {
	return typeof input === "object" && input !== null && !Array.isArray(input);
}
// src/shared/net/clothes.ts
/**
* Colours of clothing that a phone can tell apart in its camera picture. When people stand face to face, this
* is how the authority knows which of them was hit.
*/
var CLOTHES = [
	"RED",
	"YELLOW",
	"GREEN",
	"BLUE",
	"WHITE",
	"BLACK"
];
// src/shared/net/rules.ts
var VERSUS_MODES = ["FREE_FOR_ALL", "TEAM_DEATHMATCH"];
var TEAMS = ["ALPHA", "BRAVO"];
var VERSUS_MODE_SPECS = {
	FREE_FOR_ALL: {
		name: "Free for all",
		teams: false,
		target: 10,
		duration: 240
	},
	TEAM_DEATHMATCH: {
		name: "Team deathmatch",
		teams: true,
		target: 20,
		duration: 300
	}
};
var VENUES = ["ARENA", "FACE_TO_FACE"];
var VERSUS = {
	maxPlayers: 8,
	minPlayers: 2,
	/** Seconds between the start and play, in which the phones load the arena. */
	countdown: 5,
	/** Seconds until a defeated player is back, and then cannot be harmed unless they shoot. */
	respawn: 4,
	protection: 2,
	/** Seconds without harm until the shield comes back, and points per second. */
	shieldDelay: 5,
	shieldRate: 12,
	/** Metres from the middle of the arena to each player's place. */
	arenaRadius: 3.5,
	/** How far a player in true AR can step away from their place, and how fast. */
	reach: 1.5,
	reachUp: .8,
	maxSpeed: 4,
	/** Metres per second that not even lost and regained tracking would make of a real walk. */
	impossibleSpeed: 12,
	/** Pulls of the trigger per second beyond what any finger can do. */
	impossiblePulls: 25,
	/** What can be hit: a ball a little below the eyes, and one around the legs. */
	bodyRadius: .42,
	bodyDrop: .28,
	legsRadius: .4,
	legsDrop: 1.05,
	/**
	* The barrier that players in the arena can crouch behind: seconds it lasts, seconds of it that come back per
	* second, and how many there must be to raise it again.
	*/
	cover: {
		seconds: 3,
		recharge: .5,
		minimum: .8
	},
	/** Points. Only the authority hands them out. */
	score: {
		elimination: 100,
		assist: 40,
		damage: .5
	},
	/** Seconds after which harm done to someone no longer counts as an assist. */
	assistWindow: 8
};
var NET = {
	/** Steps per second of the authority. Same as on the phones. */
	tickRate: 60,
	/** Ticks between two snapshots, which makes 20 per second. */
	snapshotTicks: 3,
	/** Milliseconds by which others are shown in the past, so that there is always a next snapshot. */
	interpolationDelay: 120,
	/** Milliseconds that the authority looks back at most, to judge a shot by what the player saw. */
	maxRewind: 300,
	/**
	* Seconds between two messages with a player's aim: as often as others hear of it, more often while they
	* shoot, and at least now and then if nothing changes. See `AimPace`.
	*/
	aimInterval: .05,
	fireAimInterval: 1 / 30,
	aimKeepAlive: .25,
	/** Seconds between two pings, and without any message until either side gives a connection up. */
	pingInterval: 2,
	silence: 8,
	/**
	* Face to face, a shot is judged by the first picture taken after it, so that whoever got behind a wall in time is
	* safe. Milliseconds to wait for that, and the age up to which an older one will do.
	*/
	sightWait: 400,
	maxSightAge: 350,
	/** Seconds that the place of a disconnected player is kept. */
	grace: 20
};
/** Face to face, there are only so many colours to tell players apart. */
function maxPlayers(venue) {
	return venue === "FACE_TO_FACE" ? CLOTHES.length : VERSUS.maxPlayers;
}
/** Why a match cannot start yet. The authority enforces it, and the UI explains it. */
function findStartProblem(mode, venue, players) {
	if (players.length < VERSUS.minPlayers) return "players";
	if (VERSUS_MODE_SPECS[mode].teams && TEAMS.some((team) => !players.some((player) => player.team === team))) return "teams";
	if (venue === "FACE_TO_FACE" && players.length > 2 && players.some(({ clothes }) => clothes === null)) return "clothes";
	return players.every(({ ready }) => ready) ? void 0 : "ready";
}
// src/shared/net/protocol.ts
/** Characters. Nothing that a client sends is longer. Proof of an account takes the most. */
var MAX_CLIENT_MESSAGE = 4096;
/** Without 0, O, 1, I and L, which are easily confused when read out. */
var CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
/** Makes a room code of whatever a player typed. */
function normalizeCode(input) {
	return Array.from(input.toUpperCase()).filter((letter) => CODE_ALPHABET.includes(letter)).slice(0, 6).join("");
}
var id = text(64);
/** An emoji can take many units, so this is generous. `normalizeCallsign` does the rest. */
var callsign = text(256);
var code = text(6);
var mode = oneOf(VERSUS_MODES);
var team = oneOf(TEAMS);
var venue = oneOf(VENUES);
var clothes = oneOf(CLOTHES);
var weapon = oneOf(WEAPON_IDS);
var visibility = oneOf(["public", "private"]);
var meters = num(-1e3, 1e3);
var degrees = num(-1e6, 1e6);
var milliseconds = num(0, Number.MAX_SAFE_INTEGER);
var count = num(0, 1e9);
var points = num(0, 1e4);
/**
* All that a client can say. These are wishes and inputs. There is deliberately no message for hits,
* damage, eliminations, score or winners, since those are for the authority alone to decide.
*/
var clientMessage = tagged({
	/** The first message. `resume` is the token of a session that lost its connection. */
	hello: {
		version: count,
		callsign,
		weapon,
		resume: nullable(text(128))
	},
	ping: { sent: milliseconds },
	list: {},
	/** Rooms to play face to face are always private. */
	create: {
		mode,
		visibility,
		venue
	},
	join: { code },
	leave: {},
	ready: { ready: bool },
	team: { team },
	mode: { mode },
	weapon: { weapon },
	/** What the player wears, so that others can be told who they hit face to face. */
	clothes: { clothes },
	start: {},
	trigger: { down: bool },
	reload: {},
	/** Down behind the barrier for as long as it holds, or up again. In the arena only. */
	cover: { down: bool },
	/** Uses the power-up that the authority has given the player, if any. */
	"power-up": {},
	/**
	* Proof of who the player is, as the account service has signed it. What they own and how far they are
	* is looked up by the server, and there is no message for it.
	*/
	account: { token: text(3800) }
});
var vector = object({
	x: meters,
	y: meters,
	z: meters
});
var score = object({
	playerId: id,
	kills: count,
	assists: count,
	deaths: count,
	score: count
});
var result = object({
	/** `abandoned`: too few were left, so nobody won. */
	reason: oneOf([
		"target",
		"time",
		"abandoned"
	]),
	/** Empty for a draw. */
	winners: list(id, VERSUS.maxPlayers),
	winningTeam: nullable(team),
	/** The best first. Includes those who left early. */
	standings: list(object({
		playerId: id,
		callsign,
		team: nullable(team),
		kills: count,
		assists: count,
		deaths: count,
		score: count
	}), 64)
});
var room = object({
	code,
	visibility,
	mode,
	venue,
	hostId: id,
	players: list(object({
		playerId: id,
		callsign,
		team: nullable(team),
		ready: bool,
		connected: bool,
		weapon,
		/** The colour of what they wear, once they have said so. Different for everyone. */
		clothes: nullable(clothes),
		/** Only ever one that their account owns. */
		title: nullable(oneOf(TITLE_IDS)),
		/** Whether the name belongs to an account. Anyone can call themselves anything otherwise. */
		registered: bool
	}), VERSUS.maxPlayers),
	/** Present from the countdown to the end. */
	match: nullable(object({
		matchId: id,
		/** Time of the authority. */
		startsAt: milliseconds,
		endsAt: milliseconds,
		roster: list(object({
			playerId: id,
			callsign,
			team: nullable(team),
			weapon,
			/** Their place, and the direction that is straight ahead for them. */
			place: object({
				x: meters,
				z: meters,
				yaw: degrees
			})
		}), VERSUS.maxPlayers),
		scores: list(score, VERSUS.maxPlayers)
	})),
	/** Of the last match, until the next begins. */
	result: nullable(result)
});
/**
* Moments. A client that misses one still gets the same state in the end. Those that happen all the time in
* play travel as bytes, see `eventCodec`.
*/
var roomEvent = tagged({
	joined: {
		playerId: id,
		callsign
	},
	left: {
		playerId: id,
		callsign,
		reason: oneOf([
			"left",
			"timeout",
			"removed"
		])
	},
	disconnected: {
		playerId: id,
		callsign
	},
	reconnected: {
		playerId: id,
		callsign
	},
	"host-changed": {
		playerId: id,
		callsign
	},
	"match-started": { matchId: id },
	"match-ended": { result },
	/** `distance` is how far light got. Other shots fly until their `impact`, or out of range. */
	shot: {
		shotId: count,
		playerId: id,
		origin: vector,
		direction: vector,
		distance: nullable(meters)
	},
	impact: {
		shotId: count,
		playerId: id,
		point: vector
	},
	damage: {
		attackerId: id,
		targetId: id,
		shield: points,
		health: points,
		/** Whether this took the last of the target's shield. */
		shieldBroke: bool,
		defeated: bool
	},
	respawned: { playerId: id },
	"power-up-used": {
		playerId: id,
		powerUp: oneOf(POWER_UP_IDS)
	},
	score: {
		playerId: id,
		kills: count,
		assists: count,
		deaths: count,
		score: count
	}
});
var ROOM_ERRORS = [
	"outdated",
	"no-such-room",
	"room-full",
	"match-running",
	"server-full",
	"not-allowed",
	"cannot-start",
	"weapon-not-owned",
	"clothes-taken",
	"removed",
	"replaced"
];
var reward = object({
	lines: list(object({
		source: oneOf(XP_SOURCES),
		count,
		xp: count
	}), XP_SOURCES.length),
	gained: count,
	xp: count,
	achievements: list(oneOf(ACHIEVEMENT_IDS), ACHIEVEMENT_IDS.length),
	items: list(oneOf(ITEM_IDS), ITEM_IDS.length)
});
tagged({
	/** `resumed` says whether the client got its old session back. */
	welcome: {
		playerId: id,
		token: text(128),
		resumed: bool
	},
	pong: {
		sent: milliseconds,
		time: milliseconds
	},
	error: { code: oneOf(ROOM_ERRORS) },
	rooms: { rooms: list(object({
		code,
		mode,
		host: callsign,
		players: count
	}), 50) },
	/** Everything about the room the client is in, after each change, or `null` if in none. */
	room: { room: nullable(room) },
	event: { event: roomEvent },
	/** Whether the server knows the player's account, so that matches count for it. */
	account: { known: bool },
	/** What a match has brought, once it is stored. `null` if it did not count or could not be stored. */
	reward: {
		matchId: id,
		reward: nullable(reward)
	}
});
var decodeClientMessage = clientMessage;
/** What only the authority says. A client that sends any of it wants to decide a result. */
var FORGERIES = /* @__PURE__ */ new Set([
	...[
		"damage",
		"impact",
		"respawned",
		"score",
		"match-started",
		"match-ended",
		"power-up-used"
	],
	...[
		"event",
		"room",
		"snapshot",
		"welcome"
	],
	...[
		"damage_dealt",
		"player_killed",
		"match_winner",
		"kill",
		"winner",
		"health",
		"ammo",
		"xp"
	],
	...[
		"reward",
		"level",
		"progress",
		"achievement",
		"item",
		"currency"
	]
]);
/** Whether a message that `decodeClientMessage` refused claims a result. */
function isForgery(input) {
	const type = decodeText(object({ type: text(64) }), input)?.type;
	return type !== void 0 && FORGERIES.has(type.toLowerCase());
}
// src/shared/net/Conduct.ts
/**
* How much each one counts. Bad networks and lost tracking can cause a few of the light ones, whereas
* nothing but a changed client sends a forged result.
*/
var WEIGHTS = {
	malformed: 2,
	flood: .5,
	"forged-result": 60,
	"fire-rate": 12,
	movement: 3,
	weapon: 15,
	membership: 10
};
/** Beyond this the player has to go. */
var LIMIT = 100;
/** Forgiven per second. */
var FORGIVENESS = 2;
/** From here on it is not by accident any more. */
var SUSPICIOUS = LIMIT / 2;
/**
* How a client has behaved. This does not protect the match, since the authority never lets a violation
* take effect in the first place. It gets rid of those who keep trying, and makes them visible.
*/
var Conduct = class {
	burden = 0;
	/** Milliseconds, time of the authority. */
	since = 0;
	counts = /* @__PURE__ */ new Map();
	/** @returns How often this client has done it so far. */
	add(violation, now) {
		this.burden = this.weigh(now) + WEIGHTS[violation];
		this.since = now;
		const count = (this.counts.get(violation) ?? 0) + 1;
		this.counts.set(violation, count);
		return count;
	}
	get intolerable() {
		return this.burden > LIMIT;
	}
	isSuspicious(now) {
		return this.weigh(now) >= SUSPICIOUS;
	}
	weigh(now) {
		return Math.max(0, this.burden - (now - this.since) / 1e3 * FORGIVENESS);
	}
};
// src/shared/net/aimCodec.ts
/**
* Where a player is and looks is most of what a phone sends, so it is the one input in bytes. As text it took
* about 145 of them.
*
* | Bytes | Content                                                         |
* | ----- | --------------------------------------------------------------- |
* | 1     | `KIND`                                                          |
* | 6     | position beside the player's place, in millimetres              |
* | 4     | yaw and pitch, in hundredths of a degree                        |
* | 8     | time of the authority at which the player sees the others       |
*/
var KIND$3 = 1;
var SIZE$1 = 19;
/** @returns `undefined` for anything else. Whether the player can really be there is for the match to judge. */
function decodeAim(bytes) {
	if (bytes.byteLength !== SIZE$1) return void 0;
	const data = new DataView(bytes.buffer, bytes.byteOffset, SIZE$1);
	const pitch = data.getInt16(9) / 100;
	const view = data.getFloat64(11);
	if (data.getUint8(0) !== KIND$3 || Math.abs(pitch) > 90) return void 0;
	if (!(view >= 0 && view <= Number.MAX_SAFE_INTEGER)) return void 0;
	return {
		x: data.getInt16(1) / 1e3,
		y: data.getInt16(3) / 1e3,
		z: data.getInt16(5) / 1e3,
		yaw: data.getInt16(7) / 100,
		pitch,
		view
	};
}
/** To at least -180 and less than 180. */
function wrapDegrees(degrees) {
	return ((degrees + 180) % 360 + 360) % 360 - 180;
}
var { size: SIZE, cell: CELL } = {
	/** Cells along each side. */
	size: 24,
	/** Degrees that a cell covers. A person 10 metres away is about 4 cells wide. */
	cell: .75
};
var KIND$2 = 2;
var HEADER$1 = 15;
var ROW = SIZE / 2;
/** @returns `undefined` for anything else. */
function decodeSight(bytes) {
	if (bytes.byteLength < HEADER$1 || bytes[0] !== KIND$2) return void 0;
	const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const time = data.getFloat64(1);
	const pitch = data.getInt16(11) / 100;
	const first = data.getUint8(13);
	const rows = data.getUint8(14);
	if (!(time >= 0 && time <= Number.MAX_SAFE_INTEGER) || Math.abs(pitch) > 90) return void 0;
	if (first + rows > SIZE || bytes.byteLength !== HEADER$1 + rows * ROW) return void 0;
	const cells = new Uint8Array(SIZE * SIZE);
	for (let i = 0; i < rows * ROW; i++) {
		const pair = data.getUint8(HEADER$1 + i);
		const at = first * SIZE + i * 2;
		cells[at] = pair >> 4;
		cells[at + 1] = pair & 15;
	}
	if (cells.some((cell) => cell >= 2 + CLOTHES.length)) return void 0;
	return {
		time,
		yaw: data.getInt16(9) / 100,
		pitch,
		cells
	};
}
/** @returns The cell that a direction leads to, or `undefined` if it shows nobody or lies outside. */
function findPerson(sight, yaw, pitch) {
	const across = wrapDegrees(sight.yaw - yaw) * Math.cos(pitch * Math.PI / 180);
	const column = Math.floor(across / CELL + SIZE / 2);
	const row = Math.floor((sight.pitch - pitch) / CELL + SIZE / 2);
	if (column < 0 || column >= SIZE || row < 0 || row >= SIZE) return void 0;
	const cell = row * SIZE + column;
	return sight.cells[cell] ? cell : void 0;
}
/** At least this much of a person has to be of a player's colour, and this many times the next best. */
var MIN_SHARE = .12;
var MIN_LEAD = 1.5;
/**
* Which of several players someone in the picture is, by what they wear.
* @param cell From `findPerson`.
* @returns `undefined` if it is not clear. Nobody should lose health because of a guess.
*/
function recognize({ cells }, cell, candidates) {
	const figure = [cell];
	const seen = new Set(figure);
	let top = SIZE;
	let bottom = 0;
	for (const at of figure) {
		const [row, column] = [Math.floor(at / SIZE), at % SIZE];
		top = Math.min(top, row);
		bottom = Math.max(bottom, row);
		for (const next of [
			row > 0 ? at - SIZE : -1,
			row < SIZE - 1 ? at + SIZE : -1,
			column > 0 ? at - 1 : -1,
			column < SIZE - 1 ? at + 1 : -1
		]) {
			if (next < 0 || seen.has(next) || !cells[next]) continue;
			seen.add(next);
			figure.push(next);
		}
	}
	const waist = top + (bottom - top) * .6;
	const centre = cell % SIZE;
	const shares = /* @__PURE__ */ new Map();
	let total = 0;
	for (const at of figure) {
		const away = at % SIZE - centre;
		const weight = (Math.floor(at / SIZE) <= waist ? 1 : .25) / (1 + away * away / 9);
		total += weight;
		const colour = CLOTHES[(cells[at] ?? 0) - 2];
		if (colour) shares.set(colour, (shares.get(colour) ?? 0) + weight);
	}
	const [best, second] = candidates.map((colour) => ({
		colour,
		share: (shares.get(colour) ?? 0) / total
	})).sort((a, b) => b.share - a.share);
	if (!best || best.share < MIN_SHARE) return void 0;
	return best.share >= (second?.share ?? 0) * MIN_LEAD ? best.colour : void 0;
}
/**
* Who stands where a shot went.
* @param others Everyone but the shooter, also those who cannot be harmed right now.
*/
function findSeen(sight, yaw, pitch, others) {
	const cell = findPerson(sight, yaw, pitch);
	if (cell === void 0) return void 0;
	if (others.length === 1) return others[0];
	const seen = recognize(sight, cell, others.flatMap(({ clothes }) => clothes ?? []));
	return seen && others.find(({ clothes }) => clothes === seen);
}
// src/shared/net/eventCodec.ts
/**
* In a busy match, shots and what they do are more traffic than snapshots. So these events travel as bytes,
* and all of one tick together. As text, a single shot took about 175 bytes. Everything else that
* happens is rare, and stays text. As in snapshots, a player is their number in the roster.
*
* | Event    | Bytes | Content after its kind and the number of the player                             |
* | -------- | ----- | ------------------------------------------------------------------------------- |
* | `shot`   | 20    | 4 id, 6 origin in cm, 6 direction, 2 distance in cm                             |
* | `impact` | 12    | 4 id, 6 point in cm                                                             |
* | `damage` | 8     | 1 target, 1 flags, 2 shield and 2 health in tenths                              |
* | `score`  | 12    | 2 eliminations, 2 assists, 2 defeats, 4 points                                  |
*/
var KIND$1 = 2;
var SHOT = 1;
var IMPACT = 2;
var DAMAGE = 3;
var SCORE = 4;
var LARGEST = 20;
var SHIELD_BROKE = 1;
var DEFEATED = 2;
/** For shots that fly instead of arriving at once. */
var NO_DISTANCE = 65535;
/** Finer than a hundredth of a degree. */
var DIRECTION = 32767;
function isPlayEvent(event) {
	const { type } = event;
	return type === "shot" || type === "impact" || type === "damage" || type === "score";
}
function encodeEvents(events, roster) {
	const bytes = new Uint8Array(1 + events.length * LARGEST);
	const data = new DataView(bytes.buffer);
	const indexOf = (id) => roster.findIndex(({ playerId }) => playerId === id);
	data.setUint8(0, KIND$1);
	let at = 1;
	for (const event of events) switch (event.type) {
		case "shot":
			data.setUint8(at, SHOT);
			data.setUint8(at + 1, indexOf(event.playerId));
			data.setUint32(at + 2, event.shotId);
			writeVector(data, at + 6, event.origin, 100);
			writeVector(data, at + 12, event.direction, DIRECTION);
			data.setUint16(at + 18, event.distance === null ? NO_DISTANCE : Math.round(event.distance * 100));
			at += 20;
			break;
		case "impact":
			data.setUint8(at, IMPACT);
			data.setUint8(at + 1, indexOf(event.playerId));
			data.setUint32(at + 2, event.shotId);
			writeVector(data, at + 6, event.point, 100);
			at += 12;
			break;
		case "damage":
			data.setUint8(at, DAMAGE);
			data.setUint8(at + 1, indexOf(event.attackerId));
			data.setUint8(at + 2, indexOf(event.targetId));
			data.setUint8(at + 3, (event.shieldBroke ? SHIELD_BROKE : 0) | (event.defeated ? DEFEATED : 0));
			data.setUint16(at + 4, tenths$1(event.shield));
			data.setUint16(at + 6, tenths$1(event.health));
			at += 8;
			break;
		case "score":
			data.setUint8(at, SCORE);
			data.setUint8(at + 1, indexOf(event.playerId));
			data.setUint16(at + 2, event.kills);
			data.setUint16(at + 4, event.assists);
			data.setUint16(at + 6, event.deaths);
			data.setUint32(at + 8, event.score);
			at += 12;
	}
	return bytes.subarray(0, at);
}
/** Upwards, so that no harm at all looks like none. Tolerates rounding errors. */
function tenths$1(value) {
	return Math.ceil(value * 10 - 1e-6);
}
function writeVector(data, at, { x, y, z }, parts) {
	data.setInt16(at, Math.round(x * parts));
	data.setInt16(at + 2, Math.round(y * parts));
	data.setInt16(at + 4, Math.round(z * parts));
}
// src/shared/net/snapshotCodec.ts
/**
* Snapshots are sent all the time, so they are bytes instead of JSON, at about a tenth of the size. Whatever stays the same during a match, such as names, teams and weapons, is left
* out: a player is only their number in the roster. The part about the players is the same for a
* whole room, and is written once however many are in it.
*
* | Bytes | Header, for one receiver           | Bytes | Each player                         |
* | ----- | ---------------------------------- | ----- | ----------------------------------- |
* | 1     | `KIND`                             | 1     | number in the roster                |
* | 8     | time                               | 1     | flags                               |
* | 2     | shots left                         | 6     | position, in centimetres            |
* | 1     | reloading                          | 4     | yaw and pitch, in hundredths        |
* | 2     | milliseconds until the respawn     | 4     | health and shield, in tenths        |
* | 1     | power-up, counted from 1           |       |                                     |
* | 1     | progress to the next, in hundredths|       |                                     |
* | 1     | cover that is left, in hundredths  |       |                                     |
*/
var KIND = 1;
var HEADER = 17;
var PLAYER = 16;
var ALIVE = 1;
var PROTECTED = 2;
/** Three bits from here on: the active power-up, counted from 1. */
var EFFECT_SHIFT = 2;
var COVERED = 32;
function encodePlayers(players, roster) {
	const bytes = new Uint8Array(players.length * PLAYER);
	const view = new DataView(bytes.buffer);
	players.forEach(({ playerId, position, rotation, health, shield, ...state }, index) => {
		const at = index * PLAYER;
		view.setUint8(at, roster.findIndex((entry) => entry.playerId === playerId));
		view.setUint8(at + 1, (state.alive ? ALIVE : 0) | (state.protected ? PROTECTED : 0) | (state.covered ? COVERED : 0) | (state.effect === null ? 0 : POWER_UP_IDS.indexOf(state.effect) + 1) << EFFECT_SHIFT);
		view.setInt16(at + 2, Math.round(position.x * 100));
		view.setInt16(at + 4, Math.round(position.y * 100));
		view.setInt16(at + 6, Math.round(position.z * 100));
		view.setInt16(at + 8, Math.round(wrapDegrees(rotation.yaw) * 100));
		view.setInt16(at + 10, Math.round(rotation.pitch * 100));
		view.setUint16(at + 12, tenths(health));
		view.setUint16(at + 14, tenths(shield));
	});
	return bytes;
}
/** @param players From `encodePlayers`. */
function encodeSnapshot(time, players, own) {
	const bytes = new Uint8Array(HEADER + players.length);
	const view = new DataView(bytes.buffer);
	view.setUint8(0, KIND);
	view.setFloat64(1, time);
	view.setUint16(9, own.ammo);
	view.setUint8(11, own.reloading ? 1 : 0);
	view.setUint16(12, own.respawnIn);
	view.setUint8(14, own.powerUp === null ? 0 : POWER_UP_IDS.indexOf(own.powerUp) + 1);
	view.setUint8(15, Math.floor(own.powerUpProgress * 100));
	view.setUint8(16, Math.ceil(own.cover * 100));
	bytes.set(players, HEADER);
	return bytes;
}
/** Upwards, so that nobody who is still alive appears to have nothing left. Tolerates rounding errors. */
function tenths(value) {
	return Math.ceil(value * 10 - 1e-6);
}
// src/shared/combat/Vitals.ts
/** Health and shield. The shield absorbs damage first. */
var Vitals = class {
	spec;
	currentHealth;
	currentShield;
	constructor(spec) {
		this.spec = spec;
		this.currentHealth = spec.maxHealth;
		this.currentShield = spec.maxShield;
	}
	get health() {
		return this.currentHealth;
	}
	get shield() {
		return this.currentShield;
	}
	get defeated() {
		return this.currentHealth <= 0;
	}
	damage(amount) {
		assertAmount(amount);
		const shield = Math.min(this.currentShield, amount);
		const health = Math.min(this.currentHealth, amount - shield);
		this.currentShield -= shield;
		this.currentHealth -= health;
		return {
			shield,
			health,
			shieldBroke: shield > 0 && this.currentShield <= 0
		};
	}
	/** Has no effect once defeated; coming back is a respawn, which is `reset`. */
	heal(amount) {
		assertAmount(amount);
		if (this.defeated) return;
		this.currentHealth = Math.min(this.spec.maxHealth, this.currentHealth + amount);
	}
	rechargeShield(amount) {
		assertAmount(amount);
		if (this.defeated) return;
		this.currentShield = Math.min(this.spec.maxShield, this.currentShield + amount);
	}
	reset() {
		this.currentHealth = this.spec.maxHealth;
		this.currentShield = this.spec.maxShield;
	}
};
function assertAmount(amount) {
	if (!Number.isFinite(amount) || amount < 0) throw new RangeError(`Expected a non-negative amount, got ${amount}`);
}
// src/shared/combat/raycast.ts
/**
* Distance along a ray to where it enters a sphere, zero if it starts inside, or `undefined` if it
* misses.
* @param direction Unit vector.
*/
function raySphereDistance(origin, direction, center, radius) {
	const x = center.x - origin.x;
	const y = center.y - origin.y;
	const z = center.z - origin.z;
	const outside = x * x + y * y + z * z - radius * radius;
	if (outside <= 0) return 0;
	const along = x * direction.x + y * direction.y + z * direction.z;
	if (along <= 0) return void 0;
	const discriminant = along * along - outside;
	return discriminant < 0 ? void 0 : along - Math.sqrt(discriminant);
}
// src/shared/net/body.ts
var LEGS = VERSUS.legsDrop - VERSUS.bodyDrop;
var legs = {
	x: 0,
	y: 0,
	z: 0
};
/**
* Where a ray meets a player in the arena, or `undefined` if it misses. Head and chest are one ball, the legs
* another. Used by the authority, and by phones to show at once what the authority will say.
* @param chest The middle of the upper ball.
*/
function rayBodyDistance(origin, direction, chest) {
	legs.x = chest.x;
	legs.y = chest.y - LEGS;
	legs.z = chest.z;
	const upper = raySphereDistance(origin, direction, chest, VERSUS.bodyRadius);
	const lower = raySphereDistance(origin, direction, legs, VERSUS.legsRadius);
	if (upper === void 0 || lower === void 0) return upper ?? lower;
	return Math.min(upper, lower);
}
// src/shared/combat/specs.ts
var PLAYER_VITALS = {
	maxHealth: 100,
	maxShield: 50
};
// src/shared/weapons/approachZero.ts
/** Treats a tiny rest as zero, or rounding errors would cost a whole step now and then. */
function approachZero(value, amount) {
	const rest = value - amount;
	return rest > 1e-9 ? rest : 0;
}
// src/shared/weapons/FireControl.ts
/** Seconds for which a tap that came slightly too early is remembered. */
var TAP_MEMORY = .12;
function createFireControl(spec) {
	switch (spec.mode) {
		case "single": return new SingleFire();
		case "auto": return new AutoFire();
		case "burst": return new BurstFire(spec.shots, spec.interval);
		case "charge": return new ChargeFire(spec.seconds);
	}
}
var SingleFire = class {
	memory = 0;
	get charge() {
		return 0;
	}
	press() {
		this.memory = TAP_MEMORY;
	}
	release() {}
	cancel() {
		this.memory = 0;
	}
	update(step) {
		if (this.memory <= 0) return void 0;
		this.memory -= step;
		return "pull";
	}
	begin() {
		this.memory = 0;
		return true;
	}
};
var AutoFire = class extends SingleFire {
	held = false;
	press() {
		super.press();
		this.held = true;
	}
	release() {
		this.held = false;
	}
	cancel() {
		super.cancel();
		this.held = false;
	}
	update(step) {
		return super.update(step) ?? (this.held ? "pull" : void 0);
	}
};
var BurstFire = class extends SingleFire {
	shots;
	interval;
	remaining = 0;
	untilNext = 0;
	constructor(shots, interval) {
		super();
		this.shots = shots;
		this.interval = interval;
	}
	cancel() {
		super.cancel();
		this.remaining = 0;
	}
	update(step) {
		if (this.remaining === 0) return super.update(step);
		this.untilNext -= step;
		if (this.untilNext > 1e-9) return void 0;
		this.untilNext += this.interval;
		this.remaining--;
		return "shot";
	}
	begin() {
		this.remaining = this.shots - 1;
		this.untilNext = this.interval;
		return super.begin();
	}
};
var ChargeFire = class extends SingleFire {
	seconds;
	remaining = 0;
	constructor(seconds) {
		super();
		this.seconds = seconds;
	}
	get charge() {
		return this.remaining > 0 ? 1 - this.remaining / this.seconds : 0;
	}
	cancel() {
		super.cancel();
		this.remaining = 0;
	}
	update(step) {
		if (this.remaining === 0) return super.update(step);
		this.remaining -= step;
		if (this.remaining > 1e-9) return void 0;
		this.remaining = 0;
		return "shot";
	}
	begin() {
		super.begin();
		this.remaining = this.seconds;
		return false;
	}
};
// src/shared/weapons/Magazine.ts
function createMagazine(spec) {
	switch (spec.reload.mode) {
		case "swap": return new SwapMagazine(spec);
		case "rounds": return new RoundsMagazine(spec);
		case "recharge": return new RoundsMagazine(spec, spec.reload.delay);
	}
}
var SwapMagazine = class {
	spec;
	shots;
	remaining = 0;
	constructor(spec) {
		this.spec = spec;
		this.shots = magazineShots(spec);
	}
	get reloading() {
		return this.remaining > 0;
	}
	get locked() {
		return this.reloading;
	}
	get progress() {
		return this.reloading ? 1 - this.remaining / this.spec.reloadTime : 0;
	}
	take() {
		this.shots--;
	}
	set(shots) {
		this.shots = Math.max(0, Math.min(magazineShots(this.spec), shots));
		this.remaining = 0;
	}
	startReload() {
		if (this.reloading || this.shots === magazineShots(this.spec)) return false;
		this.remaining = this.spec.reloadTime;
		return true;
	}
	update(step) {
		if (!this.reloading) return false;
		this.remaining = approachZero(this.remaining, step);
		if (this.remaining > 0) return false;
		this.shots = magazineShots(this.spec);
		return true;
	}
};
var RoundsMagazine = class {
	delay;
	shots;
	reloading = false;
	capacity;
	secondsPerShot;
	untilNext = 0;
	startedWith = 0;
	idle = 0;
	/** @param delay Seconds without firing after which it reloads by itself. */
	constructor(spec, delay) {
		this.delay = delay;
		this.capacity = magazineShots(spec);
		this.secondsPerShot = spec.reloadTime / this.capacity;
		this.shots = this.capacity;
	}
	get locked() {
		return this.reloading && this.delay !== void 0 && this.startedWith === 0;
	}
	get progress() {
		if (!this.reloading) return 0;
		return (this.shots - this.startedWith + 1 - this.untilNext / this.secondsPerShot) / (this.capacity - this.startedWith);
	}
	take() {
		this.shots--;
		this.reloading = false;
		this.idle = 0;
	}
	set(shots) {
		this.shots = Math.max(0, Math.min(this.capacity, shots));
		this.reloading = false;
	}
	startReload() {
		if (this.reloading || this.shots === this.capacity) return false;
		this.reloading = true;
		this.startedWith = this.shots;
		this.untilNext = this.secondsPerShot;
		return true;
	}
	update(step) {
		if (!this.reloading) {
			this.idle += step;
			if (this.delay !== void 0 && this.idle >= this.delay) this.startReload();
			return false;
		}
		this.untilNext -= step;
		let loaded = false;
		while (this.untilNext <= 1e-9 && this.shots < this.capacity) {
			this.untilNext += this.secondsPerShot;
			this.shots++;
			loaded = true;
		}
		if (this.shots === this.capacity) this.reloading = false;
		return loaded;
	}
};
/** What each level adds, as a fraction of the original value. */
var PER_LEVEL = {
	damage: .06,
	fireRate: .05,
	magazine: .1,
	/** Off the time it takes. */
	reload: .06,
	/** Off what is missing to perfect accuracy, so that no weapon ever exceeds it. */
	accuracy: .12
};
/**
* Works out the figures of an upgraded weapon.
*
* Whoever decides a match must take the levels from a source it trusts. Nothing hands out upgrades yet.
*/
function applyUpgrades(spec, upgrades) {
	const gain = (stat) => level(upgrades[stat]) * PER_LEVEL[stat];
	const shots = magazineShots(spec);
	return {
		...spec,
		damage: spec.damage * (1 + gain("damage")),
		fireRate: spec.fireRate * (1 + gain("fireRate")),
		magazineSize: (shots + Math.ceil(Number((shots * gain("magazine")).toFixed(6)))) * spec.energyCost,
		reloadTime: spec.reloadTime * (1 - gain("reload")),
		accuracy: spec.accuracy + (1 - spec.accuracy) * gain("accuracy")
	};
}
function level(value) {
	if (value === void 0 || !Number.isFinite(value)) return 0;
	return Math.min(5, Math.max(0, Math.floor(value)));
}
// src/shared/weapons/Weapon.ts
/** Spread in degrees of a steady weapon with an accuracy of 0. */
var MAX_BASE_SPREAD = 4;
/** Degrees that recoil can add at most. */
var MAX_RECOIL_SPREAD = 2;
function createWeapon({ weapon, upgrades = {} }) {
	return new EnergyWeapon(applyUpgrades(WEAPON_SPECS[weapon], upgrades));
}
/** Sums of steps are not exact. */
var ROUNDING = 1e-9;
/** Puts a weapon together from the parts that its spec asks for. */
var EnergyWeapon = class {
	spec;
	capacity;
	trigger;
	magazine;
	cooldown = 0;
	recoilSpread = 0;
	/** Recoil of a shot counts only from the next one. */
	pendingRecoil = 0;
	constructor(spec) {
		this.spec = spec;
		this.trigger = createFireControl(spec.fire);
		this.magazine = createMagazine(spec);
		this.capacity = magazineShots(spec);
	}
	get ammo() {
		return this.magazine.shots;
	}
	get reloading() {
		return this.magazine.reloading;
	}
	get canFire() {
		return this.magazine.shots > 0 && !this.magazine.locked;
	}
	get reloadProgress() {
		return this.magazine.progress;
	}
	get charge() {
		return this.trigger.charge;
	}
	get spread() {
		return (1 - this.spec.accuracy) * MAX_BASE_SPREAD + this.recoilSpread;
	}
	pressTrigger() {
		this.trigger.press();
	}
	releaseTrigger() {
		this.trigger.release();
	}
	startReload() {
		if (!this.magazine.startReload()) return false;
		this.trigger.cancel();
		return true;
	}
	reset() {
		this.trigger.cancel();
		this.magazine.set(this.capacity);
		this.cooldown = 0;
		this.recoilSpread = 0;
		this.pendingRecoil = 0;
	}
	correctAmmo(ammo) {
		this.magazine.set(ammo);
	}
	update(step, boost) {
		this.recoilSpread = Math.min(MAX_RECOIL_SPREAD, this.recoilSpread + this.pendingRecoil);
		this.pendingRecoil = 0;
		this.recoilSpread = approachZero(this.recoilSpread, this.spec.recoilRecovery * step);
		this.cooldown = this.cooldown > ROUNDING ? this.cooldown - step : 0;
		this.magazine.update(step);
		const request = this.trigger.update(step);
		if (!request) return void 0;
		if (this.magazine.locked) {
			this.trigger.cancel();
			return;
		}
		if (request === "pull" && this.cooldown > ROUNDING) return void 0;
		if (this.magazine.shots === 0) {
			this.trigger.cancel();
			return "empty";
		}
		if (request === "pull") {
			this.cooldown += 1 / (this.spec.fireRate * (boost?.fireRate ?? 1));
			if (!this.trigger.begin()) return "charging";
		}
		if (!boost?.freeShots) this.magazine.take();
		this.pendingRecoil = this.spec.recoil;
		return "fired";
	}
};
// src/shared/net/arenaSpace.ts
var RADIANS = Math.PI / 180;
/** @returns A place for each player, in the same order. */
function assignPlaces(teams) {
	const taken = {
		ALPHA: 0,
		BRAVO: 0
	};
	return teams.map((team, index) => {
		if (!team) return placeAt(360 / teams.length * index);
		const size = teams.filter((other) => other === team).length;
		const step = Math.min(30, 100 / size);
		return placeAt(TEAMS.indexOf(team) * 180 + (taken[team]++ - (size - 1) / 2) * step);
	});
}
function placeAt(angle) {
	return {
		x: Math.sin(angle * RADIANS) * VERSUS.arenaRadius,
		z: Math.cos(angle * RADIANS) * VERSUS.arenaRadius,
		yaw: angle
	};
}
/** From a player's own coordinates, in which straight ahead is -z, to those of the arena. */
function toArena(place, local, out) {
	const { x, y, z } = local;
	const [sin, cos] = [Math.sin(place.yaw * RADIANS), Math.cos(place.yaw * RADIANS)];
	out.x = place.x + x * cos + z * sin;
	out.y = y;
	out.z = place.z - x * sin + z * cos;
}
/** The unit vector in which someone looks. */
function toDirection(yaw, pitch, out) {
	const level = Math.cos(pitch * RADIANS);
	out.x = -Math.sin(yaw * RADIANS) * level;
	out.y = Math.sin(pitch * RADIANS);
	out.z = -Math.cos(yaw * RADIANS) * level;
}
function yawOf({ x, z }) {
	return Math.atan2(-x, -z) / RADIANS;
}
// src/shared/net/VersusMatch.ts
/** Metres from the middle of a player to the barrier they crouch behind. */
var BARRIER = .7;
/** Pictures that are remembered of each player. */
var SIGHTS = 6;
/** Seconds over which claims are compared. */
var CHECK_INTERVAL = .5;
/** Ticks for which positions are remembered, a little more than anyone may look back. */
var HISTORY = Math.ceil(NET.maxRewind / 1e3 * NET.tickRate) + 2;
/**
* Decides everything in a match between players: who fires, what is hit, who falls, who scores and
* who wins. It gets nothing but inputs, limits them to what a person could do, and works in fixed
* steps. It runs on the server and never on the phone of a player.
*/
var VersusMatch = class {
	random;
	venue;
	roster;
	/** Since the last call to `takeEvents`. */
	events = [];
	violations = [];
	spec;
	fighters = /* @__PURE__ */ new Map();
	/** Everyone who took part, also after leaving. */
	everyone;
	flights = [];
	glances = [];
	shotCount = 0;
	/** Seconds in play. */
	seconds = 0;
	ended;
	constructor(mode, contenders, random, spec = {}, venue = "ARENA") {
		this.random = random;
		this.venue = venue;
		this.spec = {
			...VERSUS_MODE_SPECS[mode],
			...spec
		};
		const places = assignPlaces(contenders.map(({ team }) => team));
		this.everyone = contenders.map((contender, index) => new Fighter(contender, places[index] ?? {
			x: 0,
			z: 0,
			yaw: 0
		}, () => POWER_UP_IDS[random.index(POWER_UP_IDS.length)] ?? PowerUpId.ShieldBoost));
		for (const fighter of this.everyone) this.fighters.set(fighter.playerId, fighter);
		this.roster = this.everyone.map(({ playerId, callsign, team, weapon, place }) => ({
			playerId,
			callsign,
			team,
			weapon: weapon.spec.id,
			place
		}));
	}
	get result() {
		return this.ended;
	}
	get duration() {
		return this.spec.duration;
	}
	get elapsed() {
		return this.seconds;
	}
	get scores() {
		return [...this.fighters.values()].map(toScore);
	}
	/** What everyone did, once the match is over. Whoever left before that has lost. */
	describeFacts() {
		const { ended } = this;
		if (!ended) return [];
		return this.everyone.map((fighter) => {
			const { playerId, kills, assists, deaths, shots, hits, healthLost, score } = fighter;
			const stayed = this.fighters.has(playerId);
			const facts = {
				outcome: ended.winners.includes(playerId) ? "won" : stayed && ended.winners.length === 0 ? "undecided" : "lost",
				difficulty: null,
				kills,
				assists,
				deaths,
				drones: 0,
				bosses: 0,
				waves: 0,
				shots,
				hits,
				healthLost,
				score: Math.round(score)
			};
			return {
				playerId,
				team: fighter.team,
				facts
			};
		});
	}
	takeEvents() {
		const { events } = this;
		this.events = [];
		return events;
	}
	/** What players tried since the last call. None of it has had any effect. */
	takeViolations() {
		const { violations } = this;
		this.violations = [];
		return violations;
	}
	aim(playerId, input) {
		this.fighters.get(playerId)?.aim(input);
	}
	/** What a player's phone sees around their crosshair. Means nothing in the arena. */
	see(playerId, sight) {
		if (this.venue === "FACE_TO_FACE") this.fighters.get(playerId)?.see(sight);
	}
	/** In the arena only. Face to face, there are real things to hide behind. */
	takeCover(playerId, down) {
		if (this.venue === "ARENA") this.fighters.get(playerId)?.takeCover(down);
	}
	trigger(playerId, down) {
		const fighter = this.fighters.get(playerId);
		if (!down) fighter?.weapon.releaseTrigger();
		else if (fighter) {
			fighter.pulls++;
			if (fighter.alive && !fighter.covered) fighter.weapon.pressTrigger();
		}
	}
	reload(playerId) {
		const fighter = this.fighters.get(playerId);
		if (fighter?.alive) fighter.weapon.startReload();
	}
	/** Without one, nothing happens: a second tap may have been on its way when the first was heard. */
	usePowerUp(playerId) {
		const fighter = this.fighters.get(playerId);
		const powerUp = fighter?.alive ? fighter.usePowerUp() : null;
		if (powerUp) this.events.push({
			type: "power-up-used",
			playerId,
			powerUp
		});
	}
	/**
	* A player who lost the connection is out of the arena until they are back. Costs them no point, unless they
	* were in the middle of a fight.
	*/
	setConnected(playerId, connected) {
		const fighter = this.fighters.get(playerId);
		if (!fighter) return;
		fighter.connected = connected;
		fighter.forgetClaims();
		fighter.weapon.releaseTrigger();
		if (connected) return;
		this.concede(fighter);
		if (fighter.alive) fighter.fall();
	}
	/** The player is not coming back. */
	remove(playerId) {
		const fighter = this.fighters.get(playerId);
		if (!fighter) return;
		this.concede(fighter);
		this.fighters.delete(playerId);
		this.endIfAbandoned();
	}
	/** @param now Time of the authority in milliseconds. */
	update(step, now) {
		if (this.ended) return;
		this.seconds += step;
		for (const fighter of this.fighters.values()) this.updateFighter(fighter, step, now);
		this.updateFlights(step);
		this.updateGlances(now);
		if (this.seconds >= this.spec.duration) this.end("time");
	}
	/** Ends the match without a winner if there is nobody left to fight. */
	endIfAbandoned() {
		if (this.ended) return;
		const left = [...this.fighters.values()];
		if (!(this.spec.teams ? TEAMS.every((team) => left.some((fighter) => fighter.team === team)) : left.length >= VERSUS.minPlayers)) this.end("abandoned");
	}
	/** The state of all players, to be sent to each of them. */
	describePlayers() {
		return [...this.fighters.values()].map((fighter) => fighter.describe());
	}
	/** What only the player themselves needs to know. */
	describeOwn(playerId) {
		const fighter = this.fighters.get(playerId);
		return {
			ammo: fighter?.weapon.ammo ?? 0,
			reloading: fighter?.weapon.reloading ?? false,
			respawnIn: fighter && !fighter.alive ? Math.ceil(fighter.untilRespawn * 1e3) : 0,
			powerUp: fighter?.powerUps.held ?? null,
			powerUpProgress: fighter?.powerUps.progress ?? 0,
			cover: fighter?.coverShare ?? 0
		};
	}
	updateFighter(fighter, step, now) {
		fighter.move(step, now);
		const violation = fighter.checkClaims(step);
		if (violation) this.violations.push({
			playerId: fighter.playerId,
			violation
		});
		if (!fighter.alive) {
			if (fighter.connected && fighter.waitForRespawn(step)) this.events.push({
				type: "respawned",
				playerId: fighter.playerId
			});
			return;
		}
		fighter.recover(step);
		if (fighter.weapon.update(step, fighter.powerUps.boost) === "fired") this.fire(fighter, now);
	}
	fire(shooter, now) {
		shooter.protection = 0;
		shooter.shots++;
		const { spec, spread } = shooter.weapon;
		const direction = this.scatter(shooter, spread);
		const origin = { ...shooter.position };
		const shotId = ++this.shotCount;
		const speed = this.venue === "ARENA" ? shooter.projectile.speed : void 0;
		const shot = {
			type: "shot",
			shotId,
			playerId: shooter.playerId,
			origin: shorten(origin, 100),
			direction: shorten(direction, 1e4)
		};
		if (speed !== void 0) {
			this.events.push({
				...shot,
				distance: null
			});
			this.flights.push({
				shotId,
				shooter,
				position: origin,
				direction,
				remaining: spec.range,
				damage: spec.damage * shooter.powerUps.boost.damage
			});
			return;
		}
		if (this.venue === "FACE_TO_FACE") {
			this.events.push({
				...shot,
				distance: spec.range
			});
			const flat = Math.hypot(direction.x, direction.z);
			const pressed = shooter.view + NET.interpolationDelay;
			const time = Math.min(now, Math.max(now - NET.maxRewind, pressed));
			this.glances.push({
				shooter,
				yaw: yawOf(direction) - shooter.place.yaw,
				pitch: Math.atan2(direction.y, flat) * 180 / Math.PI,
				time,
				deadline: time + NET.sightWait,
				damage: spec.damage * shooter.powerUps.boost.damage
			});
			return;
		}
		const seen = Math.min(now, Math.max(now - NET.maxRewind, shooter.view));
		const hit = this.cast(shooter, origin, direction, spec.range, seen);
		this.events.push({
			...shot,
			distance: round(hit?.distance ?? spec.range)
		});
		if (!hit || hit.blocked) return;
		shooter.hits++;
		this.damage(shooter, hit.target, spec.damage * shooter.powerUps.boost.damage);
	}
	updateFlights(step) {
		let kept = 0;
		for (let i = 0; i < this.flights.length; i++) {
			const flight = this.flights[i];
			if (!flight) continue;
			const { shooter, position, direction } = flight;
			const way = Math.min((shooter.projectile.speed ?? 0) * step, flight.remaining);
			const hit = this.cast(shooter, position, direction, way);
			advance(position, direction, hit?.distance ?? way);
			flight.remaining -= way;
			if (hit) this.burst(flight, hit);
			else if (flight.remaining > 1e-9) this.flights[kept++] = flight;
		}
		this.flights.length = Math.min(kept, this.flights.length);
	}
	burst({ shotId, shooter, position, damage }, hit) {
		const { splash } = shooter.projectile;
		this.events.push({
			type: "impact",
			shotId,
			playerId: shooter.playerId,
			point: shorten(position, 100)
		});
		const { target, blocked } = hit;
		if (!blocked) {
			shooter.hits++;
			this.damage(shooter, target, damage);
		}
		if (!splash) return;
		for (const other of this.fighters.values()) {
			if (other === target || other.covered || !canHarm(shooter, other)) continue;
			const { x, y, z } = other.position;
			if (Math.hypot(x - position.x, y - VERSUS.bodyDrop - position.y, z - position.z) - VERSUS.bodyRadius <= splash.radius) this.damage(shooter, other, damage * splash.share);
		}
	}
	/** Decides what the shots of players who stand face to face have hit. */
	updateGlances(now) {
		if (this.glances.length === 0) return;
		const waiting = [];
		for (const glance of this.glances) {
			const { shooter, time, deadline } = glance;
			const sight = shooter.sightAfter(time) ?? (now < deadline ? void 0 : shooter.lastSight);
			if (!sight) {
				if (now < deadline) waiting.push(glance);
				continue;
			}
			if (time - sight.time > NET.maxSightAge) continue;
			const others = [...this.fighters.values()].filter((fighter) => fighter !== shooter);
			const target = findSeen(sight, glance.yaw, glance.pitch, others);
			if (!target || !canHarm(shooter, target)) continue;
			shooter.hits++;
			this.damage(shooter, target, glance.damage);
		}
		this.glances = this.ended ? [] : waiting;
	}
	/** @param time When the targets were where the shot meets them. Now by default. */
	cast(shooter, origin, direction, range, time) {
		let nearest;
		for (const target of this.fighters.values()) {
			if (!canHarm(shooter, target)) continue;
			const { x, y, z, covered } = time === void 0 ? target.now : target.positionAt(time);
			const distance = rayBodyDistance(origin, direction, {
				x,
				y: y - VERSUS.bodyDrop,
				z
			});
			if (distance === void 0 || distance > (nearest?.distance ?? range)) continue;
			nearest = {
				target,
				distance: Math.max(0, distance - (covered ? BARRIER : 0)),
				blocked: covered
			};
		}
		return nearest;
	}
	damage(shooter, target, amount) {
		if (this.ended || !target.alive) return;
		const taken = target.takeDamage(amount);
		const lost = taken.shield + taken.health;
		shooter.score += lost * VERSUS.score.damage;
		shooter.powerUps.earn(lost);
		target.powerUps.earn(lost);
		target.healthLost += taken.health;
		target.harmedBy.set(shooter, this.seconds);
		const defeated = target.vitals.defeated;
		this.events.push({
			type: "damage",
			attackerId: shooter.playerId,
			targetId: target.playerId,
			...taken,
			defeated
		});
		if (defeated) this.defeat(shooter, target);
		else this.events.push({
			type: "score",
			...toScore(shooter)
		});
	}
	defeat(shooter, target) {
		target.deaths++;
		this.countAssists(shooter, target);
		target.fall();
		shooter.kills++;
		shooter.score += VERSUS.score.elimination;
		this.events.push({
			type: "score",
			...toScore(target)
		});
		this.events.push({
			type: "score",
			...toScore(shooter)
		});
		if (this.countFor(shooter) >= this.spec.target) this.end("target");
	}
	/**
	* Whoever goes in the middle of a fight has lost it to the one who hit them last. Otherwise, cutting the
	* connection would be a way out of every defeat, and bring all health back.
	*/
	concede(target) {
		if (this.ended || !target.alive) return;
		let last;
		let latest = this.seconds - VERSUS.assistWindow;
		for (const [shooter, time] of target.harmedBy) {
			if (time < latest || !this.fighters.has(shooter.playerId)) continue;
			last = shooter;
			latest = time;
		}
		if (!last) return;
		const { shield, health } = target.vitals;
		this.events.push({
			type: "damage",
			attackerId: last.playerId,
			targetId: target.playerId,
			shield,
			health,
			shieldBroke: false,
			defeated: true
		});
		this.defeat(last, target);
	}
	/** For whoever has helped to bring the target down a short while ago. */
	countAssists(shooter, target) {
		for (const [helper, time] of target.harmedBy) {
			if (helper === shooter || this.seconds - time > VERSUS.assistWindow) continue;
			if (shooter.team !== null && helper.team !== shooter.team) continue;
			helper.assists++;
			helper.score += VERSUS.score.assist;
			if (this.fighters.has(helper.playerId)) this.events.push({
				type: "score",
				...toScore(helper)
			});
		}
		target.harmedBy.clear();
	}
	/** Eliminations that count towards the target: the player's, or those of the whole team. */
	countFor({ team, kills }) {
		if (!this.spec.teams) return kills;
		return this.everyone.reduce((sum, other) => sum + (other.team === team ? other.kills : 0), 0);
	}
	end(reason) {
		if (this.ended) return;
		this.flights.length = 0;
		this.glances = [];
		const left = [...this.fighters.values()];
		const best = Math.max(0, ...left.map((fighter) => this.countFor(fighter)));
		const leaders = left.filter((fighter) => this.countFor(fighter) === best);
		const sides = new Set(leaders.map(({ team, playerId }) => this.spec.teams ? team : playerId));
		const decided = reason !== "abandoned" && best > 0 && sides.size === 1;
		this.ended = {
			reason,
			winners: decided ? leaders.map(({ playerId }) => playerId) : [],
			winningTeam: decided && this.spec.teams ? leaders[0]?.team ?? null : null,
			standings: [...this.everyone].sort((a, b) => b.kills - a.kills || b.score - a.score || a.deaths - b.deaths).map((fighter) => ({
				...toScore(fighter),
				callsign: fighter.callsign,
				team: fighter.team
			}))
		};
	}
	/** The aim, off by up to `spread` degrees. Chance is the server's, so that nobody can predict it. */
	scatter({ yaw, pitch }, spread) {
		const offset = spread * Math.sqrt(this.random.next());
		const angle = this.random.between(0, Math.PI * 2);
		const direction = {
			x: 0,
			y: 0,
			z: 0
		};
		toDirection(yaw + offset * Math.cos(angle), pitch + offset * Math.sin(angle), direction);
		return direction;
	}
};
var Fighter = class {
	place;
	playerId;
	callsign;
	team;
	clothes;
	weapon;
	projectile;
	vitals = new Vitals(PLAYER_VITALS);
	/** Of the eyes, in the arena. */
	position = {
		x: 0,
		y: 0,
		z: 0
	};
	yaw;
	pitch = 0;
	/** Time of the authority at which this player sees the others. */
	view = 0;
	connected = true;
	protection = 0;
	/** Whether the player crouches behind their barrier, whether they want to, and seconds that it holds. */
	covered = false;
	wantsCover = false;
	coverLeft = VERSUS.cover.seconds;
	/** The latest pictures, newest last. */
	sights = [];
	untilRespawn = 0;
	kills = 0;
	deaths = 0;
	score = 0;
	assists = 0;
	shots = 0;
	hits = 0;
	healthLost = 0;
	/** Who has done damage since the last respawn, and when, in seconds of the match. */
	harmedBy = /* @__PURE__ */ new Map();
	/** What is held outlasts a defeat. */
	powerUps;
	/** Of the trigger, since the last check. */
	pulls = 0;
	sinceCheck = 0;
	/** Where the player last said they were, now and at the last check. */
	claim;
	checkedClaim;
	sinceHarm = 0;
	/** Position relative to the place, and where the player says they want it to be. */
	offset = {
		x: 0,
		y: 0,
		z: 0
	};
	wanted = {
		x: 0,
		y: 0,
		z: 0
	};
	/** The latest is at `(ticks - 1) % HISTORY`. */
	history = Array.from({ length: HISTORY }, () => ({
		time: 0,
		x: 0,
		y: 0,
		z: 0,
		covered: false
	}));
	ticks = 0;
	constructor({ playerId, callsign, team, weapon, clothes = null }, place, nextPowerUp) {
		this.place = place;
		this.powerUps = new PowerUpSlot(POWER_UP_PRICE.online, nextPowerUp);
		this.playerId = playerId;
		this.callsign = callsign;
		this.team = team;
		this.clothes = clothes;
		this.weapon = createWeapon({ weapon });
		this.projectile = PROJECTILE_SPECS[this.weapon.spec.projectileType];
		this.yaw = place.yaw;
		toArena(place, this.offset, this.position);
	}
	get alive() {
		return !this.vitals.defeated && this.untilRespawn === 0;
	}
	/** From 0 to 1. */
	get coverShare() {
		return this.coverLeft / VERSUS.cover.seconds;
	}
	get now() {
		return {
			...this.position,
			covered: this.covered
		};
	}
	takeCover(down) {
		this.wantsCover = down;
		if (down) this.weapon.releaseTrigger();
		else this.covered = false;
	}
	see(sight) {
		if (sight.time <= (this.lastSight?.time ?? -1)) return;
		this.sights.push(sight);
		if (this.sights.length > SIGHTS) this.sights.shift();
	}
	get lastSight() {
		return this.sights.at(-1);
	}
	/** The first picture taken after a moment, in milliseconds. */
	sightAfter(time) {
		return this.sights.find((sight) => sight.time >= time);
	}
	/** Brings what the player claims within what a person beside their place can do. */
	aim({ x, y, z, yaw, pitch, view }) {
		this.claim = {
			x,
			y,
			z
		};
		const away = Math.hypot(x, z);
		const share = away > VERSUS.reach ? VERSUS.reach / away : 1;
		this.wanted.x = x * share;
		this.wanted.y = Math.max(-VERSUS.reachUp, Math.min(VERSUS.reachUp, y));
		this.wanted.z = z * share;
		this.yaw = this.place.yaw + yaw;
		this.pitch = pitch;
		this.view = view;
	}
	/**
	* Looks at what the player claimed over a while, since messages arrive in bunches. `aim` and the
	* weapon have already cut it down to what is possible.
	*/
	checkClaims(step) {
		this.sinceCheck += step;
		if (this.sinceCheck < CHECK_INTERVAL) return void 0;
		const { claim, checkedClaim, pulls, sinceCheck } = this;
		this.checkedClaim = claim;
		this.pulls = 0;
		this.sinceCheck = 0;
		if (pulls > VERSUS.impossiblePulls * sinceCheck) return "fire-rate";
		if (!claim || !checkedClaim) return void 0;
		return Math.hypot(claim.x - checkedClaim.x, claim.y - checkedClaim.y, claim.z - checkedClaim.z) > VERSUS.impossibleSpeed * sinceCheck ? "movement" : void 0;
	}
	forgetClaims() {
		this.claim = void 0;
		this.checkedClaim = void 0;
	}
	/** @returns The one that was used, if there was any. */
	usePowerUp() {
		const used = this.powerUps.use(this.vitals);
		if (this.powerUps.boost.freeShots) this.weapon.correctAmmo(this.weapon.capacity);
		return used;
	}
	move(step, now) {
		const { offset, wanted } = this;
		const [x, y, z] = [
			wanted.x - offset.x,
			wanted.y - offset.y,
			wanted.z - offset.z
		];
		const distance = Math.hypot(x, y, z);
		const share = distance > 0 ? Math.min(1, VERSUS.maxSpeed * step / distance) : 0;
		offset.x += x * share;
		offset.y += y * share;
		offset.z += z * share;
		toArena(this.place, offset, this.position);
		const entry = this.history[this.ticks++ % HISTORY];
		if (entry) Object.assign(entry, this.position, {
			time: now,
			covered: this.covered
		});
	}
	/** Where the player was, or as close to it as is remembered. */
	positionAt(time) {
		let later = this.now;
		for (let age = 1; age <= Math.min(this.ticks, HISTORY); age++) {
			const entry = this.history[(this.ticks - age) % HISTORY];
			if (!entry) break;
			if (entry.time <= time) return entry;
			later = entry;
		}
		return later;
	}
	takeDamage(amount) {
		this.sinceHarm = 0;
		return this.vitals.damage(amount);
	}
	recover(step) {
		this.protection = Math.max(0, this.protection - step);
		this.powerUps.update(step);
		this.updateCover(step);
		this.sinceHarm += step;
		if (this.sinceHarm >= VERSUS.shieldDelay) this.vitals.rechargeShield(VERSUS.shieldRate * step);
	}
	updateCover(step) {
		const { seconds, recharge, minimum } = VERSUS.cover;
		if (this.wantsCover && !this.covered) this.covered = this.coverLeft >= minimum;
		if (!this.covered) {
			this.coverLeft = Math.min(seconds, this.coverLeft + recharge * step);
			return;
		}
		this.coverLeft = Math.max(0, this.coverLeft - step);
		if (this.coverLeft > 0) return;
		this.covered = false;
		this.wantsCover = false;
	}
	/** Out of play until the respawn. */
	fall() {
		this.covered = false;
		this.wantsCover = false;
		this.coverLeft = VERSUS.cover.seconds;
		this.untilRespawn = VERSUS.respawn;
		this.powerUps.endEffect();
		this.harmedBy.clear();
		this.weapon.reset();
	}
	/** @returns Whether the player is back. */
	waitForRespawn(step) {
		this.untilRespawn -= step;
		if (this.untilRespawn > 1e-9) return false;
		this.untilRespawn = 0;
		this.vitals.reset();
		this.protection = VERSUS.protection;
		this.sinceHarm = 0;
		return true;
	}
	describe() {
		const { x, y, z } = this.position;
		return {
			playerId: this.playerId,
			position: {
				x: round(x),
				y: round(y),
				z: round(z)
			},
			rotation: {
				yaw: round(this.yaw),
				pitch: round(this.pitch)
			},
			health: round(this.vitals.health),
			shield: round(this.vitals.shield),
			weapon: this.weapon.spec.id,
			alive: this.alive,
			team: this.team,
			protected: this.protection > 0,
			covered: this.covered,
			effect: this.powerUps.active
		};
	}
};
function canHarm(shooter, target) {
	if (target === shooter || !target.alive || target.protection > 0) return false;
	return shooter.team === null || shooter.team !== target.team;
}
function toScore({ playerId, kills, assists, deaths, score }) {
	return {
		playerId,
		kills,
		assists,
		deaths,
		score: Math.round(score)
	};
}
function advance(position, direction, distance) {
	position.x += direction.x * distance;
	position.y += direction.y * distance;
	position.z += direction.z * distance;
}
/** For messages only. What is decided is worked out with the exact numbers. */
function shorten({ x, y, z }, parts) {
	return {
		x: Math.round(x * parts) / parts,
		y: Math.round(y * parts) / parts,
		z: Math.round(z * parts) / parts
	};
}
/** Hundredths are finer than anyone can see, and keep messages short. */
function round(value) {
	return Math.round(value * 100) / 100;
}
// src/shared/net/Room.ts
/** One room: its players, the lobby, and the match they play. All rules about them are here. */
var Room = class {
	code;
	visibility;
	currentMode;
	venue;
	random;
	output;
	rules;
	members = /* @__PURE__ */ new Map();
	hostId = "";
	match;
	matchId = "";
	/** Milliseconds, time of the authority. */
	startsAt = 0;
	result;
	constructor(code, visibility, currentMode, venue, random, output, rules = {}) {
		this.code = code;
		this.visibility = visibility;
		this.currentMode = currentMode;
		this.venue = venue;
		this.random = random;
		this.output = output;
		this.rules = rules;
	}
	get mode() {
		return this.currentMode;
	}
	get size() {
		return this.members.size;
	}
	get hostName() {
		return this.members.get(this.hostId)?.guest.callsign ?? "";
	}
	get running() {
		return this.match !== void 0;
	}
	/** @returns Why the player cannot come in, if so. */
	join(guest) {
		if (this.match) return "match-running";
		if (this.members.size >= maxPlayers(this.venue)) return "room-full";
		this.members.set(guest.playerId, {
			guest,
			team: this.chooseTeam(),
			ready: false,
			clothes: null
		});
		this.hostId ||= guest.playerId;
		this.announce(guest, "joined");
		this.output.onChange();
	}
	leave(playerId, reason) {
		const member = this.members.get(playerId);
		if (!member) return;
		this.members.delete(playerId);
		this.output.onEvent({
			type: "left",
			playerId,
			callsign: member.guest.callsign,
			reason
		});
		this.match?.remove(playerId);
		if (playerId === this.hostId) this.passOnHost();
		this.finishIfOver();
		this.output.onChange();
	}
	/** Call when a guest's connection was lost or came back. */
	connectionChanged(guest) {
		const member = this.members.get(guest.playerId);
		if (!member) return;
		if (!guest.connected) member.ready = false;
		this.match?.setConnected(guest.playerId, guest.connected);
		this.announce(guest, guest.connected ? "reconnected" : "disconnected");
		this.output.onChange();
	}
	/** Something about a guest that everyone sees has changed. */
	guestChanged() {
		this.output.onChange();
	}
	/** @returns Why the wish was refused, if so. */
	handle(playerId, message) {
		const member = this.members.get(playerId);
		if (!member) return "not-allowed";
		switch (message.type) {
			case "aim":
				this.match?.aim(playerId, message);
				return;
			case "trigger":
				if (this.match && this.match.elapsed > 0) this.match.trigger(playerId, message.down);
				return;
			case "sight":
				this.match?.see(playerId, message.sight);
				return;
			case "cover":
				this.match?.takeCover(playerId, message.down);
				return;
			case "reload":
				this.match?.reload(playerId);
				return;
			case "power-up":
				this.match?.usePowerUp(playerId);
				return;
			case "ready":
				if (this.match || member.ready === message.ready) return void 0;
				member.ready = message.ready;
				break;
			case "weapon": break;
			case "team":
				if (this.match || !VERSUS_MODE_SPECS[this.currentMode].teams) return "not-allowed";
				if (member.team === message.team) return void 0;
				if (this.teamSize(message.team) >= maxPlayers(this.venue) / 2) return "room-full";
				member.team = message.team;
				break;
			case "clothes":
				if (this.match || this.venue !== "FACE_TO_FACE") return "not-allowed";
				if (member.clothes === message.clothes) return void 0;
				for (const other of this.members.values()) if (other.clothes === message.clothes) return "clothes-taken";
				member.clothes = message.clothes;
				break;
			case "mode":
				if (playerId !== this.hostId || this.match) return "not-allowed";
				if (message.mode === this.currentMode) return void 0;
				this.changeMode(message.mode);
				break;
			case "start":
				if (playerId !== this.hostId || this.match) return "not-allowed";
				return "cannot-start";
			default: return "not-allowed";
		}
		this.output.onChange();
	}
	/** @returns Why the match cannot start, if so. */
	start(playerId, matchId, now) {
		if (playerId !== this.hostId || this.match) return "not-allowed";
		const members = [...this.members.values()];
		if (findStartProblem(this.currentMode, this.venue, members)) return "cannot-start";
		this.matchId = matchId;
		this.startsAt = now + VERSUS.countdown * 1e3;
		this.result = void 0;
		this.match = new VersusMatch(this.currentMode, members.map(({ guest: { playerId, callsign, weapon }, team, clothes }) => ({
			playerId,
			callsign,
			weapon,
			team,
			clothes
		})), this.random, this.rules, this.venue);
		this.output.onEvent({
			type: "match-started",
			matchId
		});
		this.output.onChange();
	}
	update(step, now) {
		if (!this.match || now < this.startsAt) return;
		const { match } = this;
		match.update(step, now);
		for (const event of match.takeEvents()) this.output.onEvent(event, match.roster);
		if (this.finishIfOver()) this.output.onChange();
		for (const { playerId, violation } of match.takeViolations()) this.output.onViolation(playerId, violation);
	}
	/** What changes all the time. The part that all players share is worked out only once. */
	sendSnapshots(now, send) {
		const { match } = this;
		if (!match) return;
		const time = Math.round(now);
		const players = encodePlayers(match.describePlayers(), match.roster);
		for (const { guest } of this.members.values()) if (guest.connected) send(guest.playerId, encodeSnapshot(time, players, match.describeOwn(guest.playerId)));
	}
	/** What changes rarely, the same for everyone. */
	describe() {
		const { match } = this;
		return {
			code: this.code,
			visibility: this.visibility,
			mode: this.currentMode,
			venue: this.venue,
			hostId: this.hostId,
			players: [...this.members.values()].map(({ guest, team, ready, clothes }) => ({
				playerId: guest.playerId,
				callsign: guest.callsign,
				team,
				ready,
				connected: guest.connected,
				weapon: guest.weapon,
				clothes,
				title: guest.title,
				registered: guest.registered
			})),
			match: match ? {
				matchId: this.matchId,
				startsAt: this.startsAt,
				endsAt: this.startsAt + match.duration * 1e3,
				roster: match.roster,
				scores: match.scores
			} : null,
			result: this.result ?? null
		};
	}
	finishIfOver() {
		const { match } = this;
		if (!match?.result) return false;
		for (const event of match.takeEvents()) this.output.onEvent(event, match.roster);
		this.result = match.result;
		this.match = void 0;
		for (const member of this.members.values()) member.ready = false;
		this.output.onEvent({
			type: "match-ended",
			result: match.result
		});
		this.output.onReport({
			matchId: this.matchId,
			mode: this.currentMode,
			venue: this.venue,
			seconds: match.elapsed,
			result: match.result,
			players: match.describeFacts()
		});
		return true;
	}
	/** To whoever has been here longest, preferably someone who is connected. */
	passOnHost() {
		const members = [...this.members.values()];
		const next = members.find(({ guest }) => guest.connected) ?? members[0];
		this.hostId = next?.guest.playerId ?? "";
		if (next) this.announce(next.guest, "host-changed");
	}
	changeMode(mode) {
		this.currentMode = mode;
		const members = [...this.members.values()];
		for (const member of members) member.team = null;
		for (const member of members) {
			member.team = this.chooseTeam();
			member.ready = false;
		}
	}
	/** The smaller team, if this mode has any. */
	chooseTeam() {
		if (!VERSUS_MODE_SPECS[this.currentMode].teams) return null;
		return TEAMS.reduce((best, team) => this.teamSize(team) < this.teamSize(best) ? team : best);
	}
	teamSize(team) {
		let size = 0;
		for (const member of this.members.values()) if (member.team === team) size++;
		return size;
	}
	announce({ playerId, callsign }, type) {
		this.output.onEvent({
			type,
			playerId,
			callsign
		});
	}
};
// src/shared/net/RoomServer.ts
/** What everyone gets who asks for something else than they own. */
var STARTER = WeaponId.PulseBlaster;
/**
* Messages per second that a client may send on average, and at once. Honest ones send about 30 aims and a few taps,
* and all of them together after the line has stalled for a few seconds.
*/
var RATE = 60;
var BURST = 240;
var MAX_LISTED = 50;
/**
* The same for wishes that make work for others: the whole room hears of most of them, and some of them reach
* the database. Nobody taps this fast.
*/
var WISH_RATE = 4;
var WISH_BURST = 30;
var WISHES = /* @__PURE__ */ new Set([...[
	"list",
	"create",
	"join",
	"start",
	"ready",
	"team",
	"mode",
	"weapon",
	"clothes",
	"account"
]]);
/** Milliseconds for which an account stays out after its player was thrown out. */
var ACCOUNT_PAUSE = 6e5;
/** Milliseconds between two proofs of an account. */
var PROOF_INTERVAL = 1e3;
/**
* Runs all rooms, and with them all matches. This is the authority: it takes wishes and inputs, never
* results. It has no sockets, clock or timers of its own, so that it can run anywhere.
*/
var RoomServer = class {
	options;
	/** Milliseconds since the start. */
	now = 0;
	ticks = 0;
	idCount = 0;
	sessions = /* @__PURE__ */ new Map();
	connections = /* @__PURE__ */ new Set();
	halls = /* @__PURE__ */ new Map();
	random;
	/** Accounts that were thrown out, and until when. */
	barred = /* @__PURE__ */ new Map();
	constructor(options) {
		this.options = options;
		this.random = options.createRandom();
	}
	get playerCount() {
		return this.sessions.size;
	}
	get roomCount() {
		return this.halls.size;
	}
	/** The answer to `onProof`: what is known about the player, or `null` if the proof is worth nothing. */
	setAccount(playerId, account) {
		const session = this.findSession(playerId);
		if (!session) return;
		session.proving = false;
		if (session.account) return;
		if (account) {
			if ((this.barred.get(account.accountId) ?? 0) > this.now) {
				this.expel(session, "removed");
				return;
			}
			this.replaceOthers(session, account.accountId);
			session.account = account;
			session.callsign = account.username ?? session.callsign;
		}
		const { hall } = session;
		if (hall && account) {
			if (!hall.room.running || session.provedAt <= hall.startedAt) hall.accounts.set(playerId, account.accountId);
		}
		session.connection?.send({
			type: "account",
			known: account !== null
		});
		if (account) hall?.room.guestChanged();
	}
	/** An account plays in one place at a time. Otherwise it could win in many rooms at once. */
	replaceOthers(session, accountId) {
		for (const other of [...this.sessions.values()]) if (other !== session && other.account?.accountId === accountId) this.expel(other, "replaced");
	}
	/** Ends a session at once, so that its place is not kept and its token is worth nothing any more. */
	expel(session, reason) {
		const { connection } = session;
		if (connection) {
			connection.send({
				type: "error",
				code: reason
			});
			connection.session = void 0;
			connection.close();
		}
		session.connection = void 0;
		this.endSession(session, reason === "removed" ? "removed" : "left");
	}
	/** Tells a player what a match has brought them, if they are still here. */
	sendReward(playerId, matchId, reward) {
		this.findSession(playerId)?.connection?.send({
			type: "reward",
			matchId,
			reward
		});
	}
	connect(link) {
		const connection = new ClientConnection(link, this.now, {
			onMessage: (message) => {
				this.handle(connection, message);
			},
			onViolation: (violation) => {
				this.punish(connection, violation);
			}
		});
		connection.onClosed = () => {
			this.connections.delete(connection);
			this.loseConnection(connection);
		};
		this.connections.add(connection);
		return connection;
	}
	/** Call `NET.tickRate` times per second. */
	tick() {
		const step = 1 / NET.tickRate;
		this.now = ++this.ticks * 1e3 / NET.tickRate;
		for (const connection of this.connections) connection.update(step, this.now);
		for (const session of this.sessions.values()) {
			if (session.connection) continue;
			session.offlineFor += step;
			if (session.offlineFor >= NET.grace) this.endSession(session, "timeout");
		}
		for (const { room, flush } of this.halls.values()) {
			room.update(step, this.now);
			flush();
		}
		if (this.ticks % NET.snapshotTicks === 0) this.sendSnapshots();
	}
	sendSnapshots() {
		for (const { room, sessions } of this.halls.values()) room.sendSnapshots(this.now, (playerId, snapshot) => {
			sessions.get(playerId)?.connection?.sendData(snapshot, true);
		});
	}
	handle(connection, message) {
		if (message.type === "ping") {
			connection.send({
				type: "pong",
				sent: message.sent,
				time: Math.round(this.now)
			});
			return;
		}
		const { session } = connection;
		if (message.type === "hello") {
			if (!session) this.welcome(connection, message);
			return;
		}
		if (!session) return;
		const problem = this.handleWish(session, message);
		if (problem) connection.send({
			type: "error",
			code: problem
		});
	}
	handleWish(session, message) {
		if (WISHES.has(message.type) && !session.mayWish(this.now)) {
			this.report(session, "flood");
			return;
		}
		switch (message.type) {
			case "list":
				this.sendRooms(session);
				return;
			case "create": return this.createRoom(session, message);
			case "join": {
				const hall = this.halls.get(normalizeCode(message.code));
				if (hall) return this.enter(session, hall);
				this.report(session, "membership");
				return "no-such-room";
			}
			case "leave":
				this.leaveRoom(session, "left");
				return;
			case "start":
				if (!session.hall) return this.refuseStranger(session);
				return this.startMatch(session, session.hall);
			case "team":
			case "mode":
			case "clothes":
				if (!session.hall) return this.refuseStranger(session);
				return session.hall.room.handle(session.playerId, message);
			case "account":
				this.prove(session, message.token);
				return;
			case "weapon":
				if (!this.owns(session, message.weapon)) return "weapon-not-owned";
				session.weapon = message.weapon;
				return session.hall?.room.handle(session.playerId, message);
			default: return session.hall?.room.handle(session.playerId, message);
		}
	}
	startMatch({ playerId }, hall) {
		const matchId = (this.options.createMatchId ?? (() => this.createId("match")))();
		const problem = hall.room.start(playerId, matchId, this.now);
		if (!problem) hall.startedAt = this.now;
		return problem;
	}
	findSession(playerId) {
		for (const session of this.sessions.values()) if (session.playerId === playerId) return session;
	}
	/** Each proof costs a question to another server, so one at a time, and not too many. */
	prove(session, token) {
		const { onProof } = this.options;
		if (!onProof) {
			session.connection?.send({
				type: "account",
				known: false
			});
			return;
		}
		if (session.account) {
			session.connection?.send({
				type: "account",
				known: true
			});
			return;
		}
		if (session.proving || this.now - session.provedAt < PROOF_INTERVAL) {
			this.report(session, "flood");
			return;
		}
		session.proving = true;
		session.provedAt = this.now;
		onProof(session.playerId, token);
	}
	refuseStranger(session) {
		this.report(session, "membership");
		return "not-allowed";
	}
	owns(session, weapon) {
		if (this.options.ownsWeapon?.(session.playerId, weapon) ?? ownsItem(session.account?.items ?? [], weapon)) return true;
		this.report(session, "weapon");
		return false;
	}
	report(session, violation) {
		if (session.connection) this.punish(session.connection, violation);
	}
	punish(connection, violation) {
		const { conduct, session } = connection;
		const count = conduct.add(violation, this.now);
		const removed = conduct.intolerable;
		if (count === 1 || removed) this.options.onViolation?.({
			playerId: session?.playerId ?? "",
			violation,
			count,
			removed
		});
		if (!removed) return;
		if (!session) {
			connection.send({
				type: "error",
				code: "removed"
			});
			connection.close();
			return;
		}
		if (session.account) this.bar(session.account.accountId);
		this.expel(session, "removed");
	}
	bar(accountId) {
		for (const [id, until] of this.barred) if (until <= this.now) this.barred.delete(id);
		this.barred.set(accountId, this.now + ACCOUNT_PAUSE);
	}
	welcome(connection, { version, callsign, weapon, resume }) {
		if (version !== 7) {
			connection.send({
				type: "error",
				code: "outdated"
			});
			connection.close();
			return;
		}
		const known = resume === null ? void 0 : this.sessions.get(resume);
		const session = known ?? new Session(this.createId("player"), this.options.createToken(), connection.conduct);
		const previous = session.connection;
		if (previous) {
			previous.session = void 0;
			previous.close();
		}
		session.callsign = session.account?.username ?? normalizeCallsign(callsign);
		session.connection = connection;
		session.offlineFor = 0;
		connection.session = session;
		connection.conduct = session.conduct;
		this.sessions.set(session.token, session);
		const owned = this.owns(session, weapon);
		session.weapon = owned ? weapon : STARTER;
		connection.send({
			type: "welcome",
			playerId: session.playerId,
			token: session.token,
			resumed: known !== void 0
		});
		if (!owned) connection.send({
			type: "error",
			code: "weapon-not-owned"
		});
		session.hall?.room.connectionChanged(session);
	}
	createRoom(session, { mode, visibility, venue }) {
		if (this.halls.size >= (this.options.maxRooms ?? 200)) return "server-full";
		const code = this.createCode();
		const sessions = /* @__PURE__ */ new Map();
		const toAll = (data) => {
			for (const other of sessions.values()) other.connection?.sendData(data, false);
		};
		let moments = [];
		let momentsOf = [];
		const flush = () => {
			if (moments.length === 0) return;
			const bytes = encodeEvents(moments, momentsOf);
			moments = [];
			toAll(bytes);
		};
		const everyone = (message) => {
			flush();
			toAll(JSON.stringify(message));
		};
		const room = new Room(code, venue === "FACE_TO_FACE" ? "private" : visibility, mode, venue, this.options.createRandom(), {
			onChange: () => {
				const view = room.describe();
				everyone({
					type: "room",
					room: view
				});
				this.options.onRoomChange?.(view, knownOf(hall.accounts));
			},
			onEvent: (event, roster) => {
				if (roster && isPlayEvent(event)) {
					moments.push(event);
					momentsOf = roster;
				} else everyone({
					type: "event",
					event
				});
			},
			onReport: (report) => {
				if (report.venue === "ARENA") this.options.onReport(report, knownOf(hall.accounts));
				for (const playerId of hall.accounts.keys()) if (!sessions.has(playerId)) hall.accounts.delete(playerId);
				for (const { playerId, account } of sessions.values()) hall.accounts.set(playerId, account?.accountId);
			},
			onViolation: (playerId, violation) => {
				const offender = sessions.get(playerId);
				if (offender) this.report(offender, violation);
			}
		}, this.options.rules);
		const hall = {
			room,
			sessions,
			accounts: /* @__PURE__ */ new Map(),
			startedAt: 0,
			flush
		};
		this.halls.set(code, hall);
		return this.enter(session, hall);
	}
	enter(session, hall) {
		if (session.hall === hall) return void 0;
		hall.sessions.set(session.playerId, session);
		const problem = hall.room.join(session);
		if (problem) {
			hall.sessions.delete(session.playerId);
			return problem;
		}
		const old = session.hall;
		session.hall = hall;
		hall.accounts.set(session.playerId, session.account?.accountId);
		this.options.onRoomChange?.(hall.room.describe(), knownOf(hall.accounts));
		if (old) this.removeFrom(old, session, "left");
	}
	leaveRoom(session, reason) {
		const { hall } = session;
		session.hall = void 0;
		if (hall) this.removeFrom(hall, session, reason);
		session.connection?.send({
			type: "room",
			room: null
		});
	}
	removeFrom({ room, sessions }, session, reason) {
		sessions.delete(session.playerId);
		room.leave(session.playerId, reason);
		if (room.size > 0) return;
		this.halls.delete(room.code);
		this.options.onRoomClosed?.(room.code);
	}
	sendRooms(session) {
		const rooms = [...this.halls.values()].map(({ room }) => room).filter((room) => room.visibility === "public" && !room.running).slice(0, MAX_LISTED).map(({ code, mode, hostName, size }) => ({
			code,
			mode,
			host: hostName,
			players: size
		}));
		session.connection?.send({
			type: "rooms",
			rooms
		});
	}
	loseConnection(connection) {
		const { session } = connection;
		if (!session) return;
		connection.session = void 0;
		session.connection = void 0;
		session.offlineFor = 0;
		if (session.hall) session.hall.room.connectionChanged(session);
		else this.endSession(session, "left");
	}
	endSession(session, reason) {
		this.sessions.delete(session.token);
		this.leaveRoom(session, reason);
	}
	createCode() {
		let code;
		do
			code = Array.from({ length: 6 }, () => CODE_ALPHABET[this.random.index(CODE_ALPHABET.length)]).join("");
		while (this.halls.has(code));
		return code;
	}
	/** Public, unlike tokens, so it may be predictable. */
	createId(kind) {
		return `${kind}-${++this.idCount}`;
	}
};
function knownOf(accounts) {
	const known = /* @__PURE__ */ new Map();
	for (const [playerId, accountId] of accounts) if (accountId) known.set(playerId, accountId);
	return known;
}
/** A player, who can outlive a connection. */
var Session = class {
	playerId;
	token;
	conduct;
	callsign = "";
	/** Only ever one that the player owns. */
	weapon = STARTER;
	connection;
	hall;
	account;
	/** Whether an answer is awaited, and when the last proof came, in milliseconds. */
	proving = false;
	provedAt = Number.NEGATIVE_INFINITY;
	/** Seconds since the connection was lost. */
	offlineFor = 0;
	wishes = WISH_BURST;
	wishedAt = 0;
	constructor(playerId, token, conduct) {
		this.playerId = playerId;
		this.token = token;
		this.conduct = conduct;
	}
	get title() {
		return this.account?.title ?? null;
	}
	get registered() {
		return this.account !== void 0 && this.account.username !== null;
	}
	get connected() {
		return this.connection !== void 0;
	}
	/** Whether another wish is not too much. Counts it. */
	mayWish(now) {
		const gained = (now - this.wishedAt) / 1e3 * WISH_RATE;
		this.wishes = Math.min(WISH_BURST, this.wishes + gained);
		this.wishedAt = now;
		if (this.wishes < 1) return false;
		this.wishes--;
		return true;
	}
};
/** Keeps out whatever is malformed, too much or silent for too long. */
var ClientConnection = class {
	link;
	now;
	handlers;
	session;
	conduct = new Conduct();
	onClosed = () => void 0;
	lastHeard;
	openedAt;
	allowance = BURST;
	open = true;
	constructor(link, now, handlers) {
		this.link = link;
		this.now = now;
		this.handlers = handlers;
		this.lastHeard = now;
		this.openedAt = now;
	}
	get suspicious() {
		return this.conduct.isSuspicious(this.now);
	}
	receive(data) {
		if (!this.open) return;
		this.lastHeard = this.now;
		this.allowance--;
		const { onMessage, onViolation } = this.handlers;
		if (this.allowance < 0) {
			onViolation("flood");
			return;
		}
		if (typeof data !== "string") {
			const aim = decodeAim(data);
			const sight = aim ? void 0 : decodeSight(data);
			if (aim) onMessage({
				type: "aim",
				...aim
			});
			else if (sight) onMessage({
				type: "sight",
				sight
			});
			else onViolation("malformed");
			return;
		}
		const text = data;
		const short = text.length <= MAX_CLIENT_MESSAGE;
		const message = short ? decodeText(decodeClientMessage, text) : void 0;
		if (message) onMessage(message);
		else onViolation(short && isForgery(text) ? "forged-result" : "malformed");
	}
	closed() {
		if (!this.open) return;
		this.open = false;
		this.onClosed();
	}
	close() {
		if (!this.open) return;
		this.link.close();
		this.closed();
	}
	send(message) {
		this.sendData(JSON.stringify(message), false);
	}
	sendData(data, droppable) {
		if (this.open) this.link.send(data, droppable);
	}
	update(step, now) {
		this.now = now;
		this.allowance = Math.min(BURST, Math.max(0, this.allowance) + RATE * step);
		if (now - (this.session ? this.lastHeard : this.openedAt) > NET.silence * 1e3) this.close();
	}
};
// server/accounts.ts
var log$2 = createLogger("accounts");
/** Seconds that a match must last to count, so that quick deliberate defeats are a slow way to XP. */
var MIN_SECONDS = 30;
/** Links the accounts in the database to the players in the rooms. */
var AccountDesk = class {
	store;
	rooms;
	minSeconds;
	/** Work under way, which has to be finished before the server stops. */
	pending = /* @__PURE__ */ new Set();
	constructor(store, rooms, minSeconds = MIN_SECONDS) {
		this.store = store;
		this.rooms = rooms;
		this.minSeconds = minSeconds;
	}
	/** A player says who they are. */
	onProof = (playerId, token) => {
		this.run(async () => {
			try {
				const accountId = await this.store.identify(token);
				if (accountId === null) {
					this.rooms.setAccount(playerId, null);
					return;
				}
				const { progress, title, profile } = await this.store.load(accountId);
				this.rooms.setAccount(playerId, {
					accountId,
					username: profile?.username ?? null,
					items: progress.items,
					title
				});
			} catch (error) {
				log$2.error("An account could not be looked up.", error);
				this.rooms.setAccount(playerId, null);
			}
		});
	};
	/** Stores what a match has brought to those who have an account. */
	onReport = (report, accounts) => {
		/** Someone who plays against themselves in two windows gets it once. */
		const served = /* @__PURE__ */ new Set();
		for (const { playerId, facts, team } of report.players) {
			const accountId = accounts.get(playerId);
			if (accountId === void 0) continue;
			if (served.has(accountId) || report.seconds < this.minSeconds) {
				this.rooms.sendReward(playerId, report.matchId, null);
				continue;
			}
			served.add(accountId);
			const ranked = report.players.some((other) => {
				const rival = accounts.get(other.playerId);
				return (team === null || other.team !== team) && rival !== void 0 && rival !== accountId;
			});
			this.run(async () => {
				try {
					const reward = await this.store.record(accountId, report, {
						facts,
						team
					}, ranked);
					this.rooms.sendReward(playerId, report.matchId, reward);
				} catch (error) {
					log$2.error("Progress was lost.", {
						matchId: report.matchId,
						accountId,
						facts,
						error
					});
					this.rooms.sendReward(playerId, report.matchId, null);
				}
			});
		}
	};
	async settle() {
		await Promise.all(this.pending);
	}
	run(job) {
		const work = job().finally(() => this.pending.delete(work));
		this.pending.add(work);
	}
};
// src/shared/random/Random.ts
/** Repeatable random numbers: the same seed gives the same sequence everywhere (mulberry32). */
var Random = class {
	state;
	constructor(seed) {
		this.state = seed | 0;
	}
	/** From 0 up to, but not including, 1. */
	next() {
		this.state = this.state + 0x6d2b79f5 | 0;
		let mixed = Math.imul(this.state ^ this.state >>> 15, 1 | this.state);
		mixed = mixed + Math.imul(mixed ^ mixed >>> 7, 61 | mixed) ^ mixed;
		return ((mixed ^ mixed >>> 14) >>> 0) / 4294967296;
	}
	between(min, max) {
		return min + this.next() * (max - min);
	}
	/** @returns An index into a list of `length` entries. */
	index(length) {
		return Math.floor(this.next() * length);
	}
};
// server/SecureRandom.ts
var VALUE = 4;
var POOL = 1024 * VALUE;
/**
* Chance that nobody can work out from what they have seen of it. The repeatable kind has only 32 bits of
* state, which a computer tries out in minutes: codes of private rooms and the spread of shots would be known
* in advance.
*/
var SecureRandom = class extends Random {
	pool = Buffer.alloc(0);
	used = 0;
	constructor() {
		super(0);
	}
	next() {
		if (this.used >= this.pool.length) {
			this.pool = randomBytes(POOL);
			this.used = 0;
		}
		const value = this.pool.readUInt32LE(this.used);
		this.used += VALUE;
		return value / 4294967296;
	}
};
// src/shared/time/FixedTimestep.ts
/** Absorbs floating point drift, so six steps' worth of time yields six steps, not five. */
var EPSILON = 1e-9;
/** Converts irregular frame times into whole simulation steps. */
var FixedTimestep = class {
	step;
	maxSteps;
	accumulator = 0;
	constructor(step, maxSteps) {
		this.step = step;
		this.maxSteps = maxSteps;
		if (!(step > 0) || !Number.isInteger(maxSteps) || maxSteps < 1) throw new RangeError("FixedTimestep needs a positive step and at least one step per frame");
	}
	/** How far time has moved towards the next step, from 0 to 1. Used to interpolate rendering. */
	get alpha() {
		return Math.min(Math.max(this.accumulator / this.step, 0), 1);
	}
	/** Adds elapsed seconds and returns the number of steps to simulate now. */
	advance(deltaTime) {
		this.accumulator += deltaTime;
		const due = Math.floor(this.accumulator / this.step + EPSILON);
		if (due > this.maxSteps) {
			this.accumulator = 0;
			return this.maxSteps;
		}
		this.accumulator -= due * this.step;
		return due;
	}
};
// server/startServer.ts
var log$1 = createLogger("sockets");
/** Bytes waiting to be sent, above which a slow client gets no more snapshots, and is given up. */
var SLOW = 32e3;
var HOPELESS = 1e6;
/** Ticks that may be caught up after a delay. Beyond this, all matches simply lose the time. */
var MAX_CATCH_UP = 30;
/** Milliseconds for a request to arrive. Nobody may hold a connection by sending it bit by bit. */
var REQUEST_TIMEOUT = 1e4;
/** Connects `RoomServer` to real sockets, time and chance. */
async function startServer({ port, allowedOrigins, onReport, progress, directory, minSeconds, maxConnections = 1e3, gate: limits, proxies = 0, addressHeader, site, rules, ownsWeapon, onViolation }) {
	const rooms = new RoomServer({
		createToken: () => randomBytes(24).toString("base64url"),
		createRandom: () => new SecureRandom(),
		createMatchId: randomUUID,
		onReport: (report, accounts) => {
			onReport(report);
			desk?.onReport(report, accounts);
		},
		...progress && { onProof: (playerId, token) => {
			desk?.onProof(playerId, token);
		} },
		...directory && {
			onRoomChange: directory.onRoomChange,
			onRoomClosed: directory.onRoomClosed
		},
		...rules && { rules },
		...ownsWeapon && { ownsWeapon },
		...onViolation && { onViolation }
	});
	const desk = progress && new AccountDesk(progress, rooms, minSeconds);
	const gate = new Gate({
		...GATE_LIMITS,
		...limits
	});
	let warned = false;
	const findAddress = ({ socket, headers }) => {
		const known = addressHeader && headers[addressHeader];
		if (typeof known === "string") return addressOf(known, void 0, 0);
		const header = headers["x-forwarded-for"];
		const forwarded = Array.isArray(header) ? header.join(",") : header;
		if (forwarded !== void 0 && proxies === 0 && !warned) {
			warned = true;
			log$1.warn("Someone names a proxy. If it is yours, set TRUSTED_PROXIES or ADDRESS_HEADER.");
		}
		return addressOf(socket.remoteAddress, forwarded, proxies);
	};
	const http = createServer((request, response) => {
		if (site?.(request, response)) return;
		const healthy = request.url === "/health";
		response.writeHead(healthy ? 200 : 404, { "Content-Type": "application/json" });
		response.end(healthy ? JSON.stringify({
			rooms: rooms.roomCount,
			players: rooms.playerCount
		}) : "{}");
	});
	http.headersTimeout = REQUEST_TIMEOUT;
	http.requestTimeout = REQUEST_TIMEOUT;
	http.maxConnections = maxConnections + 50;
	const sockets = new import_websocket_server.default({
		server: http,
		path: "/rooms",
		maxPayload: MAX_CLIENT_MESSAGE * 3,
		verifyClient: ({ origin, req }) => sockets.clients.size < maxConnections && (!allowedOrigins || origin !== void 0 && allowedOrigins.includes(origin)) && gate.admit(findAddress(req), performance.now())
	});
	sockets.on("connection", (socket, request) => {
		const address = findAddress(request);
		gate.enter(address, performance.now());
		attach(rooms, socket, (suspicious) => {
			gate.leave(address, performance.now(), suspicious);
		});
	});
	const timestep = new FixedTimestep(1 / NET.tickRate, MAX_CATCH_UP);
	let last = performance.now();
	const timer = setInterval(() => {
		const now = performance.now();
		const due = timestep.advance((now - last) / 1e3);
		last = now;
		for (let i = 0; i < due; i++) rooms.tick();
	}, 1e3 / NET.tickRate);
	await new Promise((resolve, reject) => {
		http.once("error", reject);
		http.listen(port, resolve);
	});
	return {
		port: http.address().port,
		close: async () => {
			clearInterval(timer);
			for (const socket of sockets.clients) socket.close(1001);
			sockets.close();
			await new Promise((resolve) => http.close(resolve));
			await Promise.all([desk?.settle(), directory?.close()]);
		}
	};
}
/** @param onClosed Hears whether the player was thrown out, or close to it. */
function attach(rooms, socket, onClosed) {
	const connection = rooms.connect({
		send: (data, droppable) => {
			if (droppable && socket.bufferedAmount > SLOW) return;
			if (socket.bufferedAmount > HOPELESS) socket.terminate();
			else socket.send(data);
		},
		close: () => {
			socket.close();
		}
	});
	socket.on("message", (data, isBinary) => {
		if (!Buffer.isBuffer(data)) connection.receive("");
		else connection.receive(isBinary ? data : data.toString("utf8"));
	});
	socket.on("close", () => {
		connection.closed();
		onClosed(connection.suspicious);
	});
	socket.on("error", () => void 0);
}
// server/main.ts
var log = createLogger("room-server");
function archive({ matchId, mode, seconds, result }) {
	log.info("Match finished", {
		matchId,
		mode,
		seconds: Math.round(seconds),
		reason: result.reason,
		players: result.standings.length
	});
}
var { addressHeader, site, port, allowedOrigins, proxies, perAddress, database, serverName, target, minSeconds } = readConfig(process.env);
var server = await startServer({
	port,
	proxies,
	...addressHeader && { addressHeader },
	...site && { site: await loadSite(site, allowedOrigins) },
	gate: { open: perAddress },
	...allowedOrigins && { allowedOrigins },
	...target !== void 0 && { rules: { target } },
	...minSeconds !== void 0 && { minSeconds },
	...database && {
		progress: new ProgressStore(database),
		directory: new RoomDirectory(new Database(database), serverName)
	},
	onReport: archive,
	onViolation: (incident) => {
		log.warn(incident.removed ? "Player removed" : "Violation", incident);
	}
});
log.info(`Listening on port ${server.port}, ${database ? "with" : "without"} accounts`);
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
	server.close().then(() => process.exit(0));
});
export {};
