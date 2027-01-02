//=============================================================================
// UCEditorStory - base of the stories written in the map editor ("Story"): the editor
// (tools\mapkit\story.py) generates one subclass per map, UCEd_<map>, with the dialogues
// attached to the characters and objects of the map and the events of the mission (JC
// arrives somewhere, a flag becomes true, the map starts). UCBoot spawns UCEd_<map> at every
// map load (conversations attached from script are not saved with the map: they are
// attached again here, and again whenever the game clears them).
//
// The generated class fills SetupStory() (attach) and TickStory() (events, dialogues that
// start when JC comes near). Flags of the editor start with UCEd.
//=============================================================================
class UCEditorStory extends Info;

var bool bRouteOnly;        // only on the UNATCO route (flag UNATCORouteCommitted)
var bool bStarted;          // the "at the start of the map" events have run
var float attachTime;
var string lastWhy;         // last reason logged for a dialogue that did not start
var name hideList[16];      // characters that vanish as soon as JC cannot see them
var name showList[16];      // characters that appear as soon as JC cannot see their place
var name goWho[32];         // characters sent somewhere (NpcGo, NpcWalk): saved with the game, unlike their mark
var vector goSpot[32];
var byte goRun[32];
var string mapTitle;        // the map's name, for the logic log (MapName)
var Actor endWho[64];       // the dialogues whose end the rules hear (EndWatch): who has each one,
var Conversation endCon[64];    // the conversation seen last (attached again after a load: a new one)
var float endSeen[64];      // and its lastPlayedTime then
var int CameWith;           // Value in the numbers (NumberOf $): what the script's output that set the rule off came
                            // with (UCScript.OutputValue, P8 slice 5b); a rule's runs each keep theirs (UCRule.RCame)
var name seenTag[64];       // the ends seen (a dialogue's UCD_<id>, an InfoLink's UCI_<id>) and when: the rules'
var float seenTime[64];       // "Wait until" steps ask (SeenAt)

function PostBeginPlay()
{
	Super.PostBeginPlay();
	SetTimer(0.5, True);
}

function DeusExPlayer Plr()
{
	return DeusExPlayer(GetPlayerPawn());
}

function bool GetF(name f)
{
	local DeusExPlayer P;

	P = Plr();
	return P != None && P.FlagBase != None && P.FlagBase.GetBool(f);
}

function SetF(name f, bool v)
{
	local DeusExPlayer P;

	P = Plr();
	if (P != None && P.FlagBase != None && f != '')
		P.FlagBase.SetBool(f, v,, 99);
}

function Actor ActorNamed(name n)
{
	local Actor A;

	foreach AllActors(class'Actor', A)
		if (A.Name == n)
			return A;
	return None;
}

function bool HasCon(Actor A, name conName)
{
	local ConListItem item;

	if (A == None)
		return False;
	for (item = ConListItem(A.ConListItems); item != None; item = item.next)
		if (item.con != None && item.con.conName == conName)
			return True;
	return False;
}

function Conversation FindCon(Actor A, name conName)
{
	local ConListItem item;

	if (A == None)
		return None;
	for (item = ConListItem(A.ConListItems); item != None; item = item.next)
		if (item.con != None && item.con.conName == conName)
			return item.con;
	return None;
}

function bool HasCopy(Actor A, name conName, string version)
{
	local ConListItem item;
	if (A==None) return False;
	for (item=ConListItem(A.conListItems); item!=None; item=item.next)
		if (item.con!=None && item.con.conName==conName && item.con.CreatedBy==version)
			return True;
	return False;
}

// Replace at the original priority. Keeping its name also preserves mission-script InfoLinks
// and the game's <conversation>_Played flag; DataLinkTrigger continues to resolve that name.
function ReplaceCon(Actor A, name originalName, optional Conversation replacement)
{
	local ConListItem item, previous, following, inserted;
	local bool found;
	if (A==None) return;
	item=ConListItem(A.conListItems);
	while (item!=None)
	{
		following=item.next;
		if (item.con!=None && item.con.conName==originalName)
		{
			if (!found && replacement!=None)
			{
				inserted=new(Level) class'ConListItem'; inserted.con=replacement; inserted.next=following;
				if (previous==None) A.conListItems=inserted; else previous.next=inserted;
				previous=inserted;
			}
			else if (previous==None) A.conListItems=following;
			else previous.next=following;
			found=True;
		}
		else previous=item;
		item=following;
	}
	if (!found && replacement!=None)
	{
		inserted=new(Level) class'ConListItem'; inserted.con=replacement;
		inserted.next=ConListItem(A.conListItems); A.conListItems=inserted;
	}
}

function ClearVoiceRefs() { class'UCVoiceBank'.static.Clear(Self); }

// Resolve cross-conversation jumps after every copy has been attached, so their
// order in the editor cannot send a jump back into an unedited original.
function Conversation BoundCopy(Conversation target)
{
	local Actor A;
	local ConListItem item;
	foreach AllActors(class'Actor', A)
		for (item=ConListItem(A.ConListItems); item!=None; item=item.next)
			if (item.con!=None && item.con.conName==target.conName
				&& item.con.conOwnerName==target.conOwnerName && Left(item.con.CreatedBy,9)=="DeusEdix:")
				return item.con;
	return target;
}

function RebindCopyJumps()
{
	local Actor A;
	local ConListItem item;
	local ConEvent e;
	local ConEventJump jump;
	foreach AllActors(class'Actor', A)
		for (item=ConListItem(A.ConListItems); item!=None; item=item.next)
			if (item.con!=None && Left(item.con.CreatedBy,9)=="DeusEdix:")
				for (e=item.con.eventList; e!=None; e=e.nextEvent)
				{
					jump=ConEventJump(e);
					if (jump!=None && jump.jumpCon!=None) jump.jumpCon=BoundCopy(jump.jumpCon);
				}
}

function VoiceRef(string speaker, string text, string path)
{
	class'UCVoiceBank'.static.Register(Self,speaker,text,path);
}

// The name the conversations use for this actor (its BindName); the editor gives one only to
// actors that had none (the conversations of the original game use the name they have), or that have only
// their class's own (a Bum placed in the editor is "Bum": the lines written for UCEd_<name> bound to nobody
// and the dialogue stopped as it started, again every frame: Crypt Test, 20 Oct 2026)
function Actor Bound(name actorName, string bindName)
{
	local Actor A;

	A = ActorNamed(actorName);
	if (A == None)
		return None;
	if (A.BindName == "" || (A.BindName != bindName && Left(bindName, 5) == "UCEd_"
		&& A.BindName == A.Class.Default.BindName))
	{
		A.BindName = bindName;
		if (ScriptedPawn(A) != None)
			ScriptedPawn(A).ConBindEvents();
		else if (DeusExDecoration(A) != None)
			DeusExDecoration(A).ConBindEvents();
	}
	return A;
}

function bool Talking()
{
	local DeusExPlayer P;

	P = Plr();
	return P == None || P.conPlay != None;
}

// A dialogue that starts when JC comes near: only if he can see the speaker (radius
// conversations of the game go through walls).
function bool NearTalk(Actor A, name conName, float dist)
{
	local DeusExPlayer P;
	local Conversation c;

	P = Plr();
	if (A == None || P == None || Talking() || VSize(P.Location - A.Location) > dist)
		return False;
	if (Pawn(A) != None && (Pawn(A).Health <= 0 || !Pawn(A).LineOfSightTo(P)))
		return Why(conName, "JC is near but out of sight");
	c = FindCon(A, conName);
	if (c == None)
		return Why(conName, "not attached to" @ A.Name);
	if (!P.CheckFlagRefs(c.flagRefList))
		return Why(conName, "conditions not met");
	if (c.bDisplayOnce && GetF(StringToName(string(conName) $ "_Played")))
		return False;
	if (!P.StartConversation(A, IM_Other, c, False, False))
		return Why(conName, "the game refused to start it (state" @ A.GetStateName() $ ")");
	Log("UCEd: dialogue" @ conName @ "started with" @ A.Name);
	return True;
}

// Why a dialogue near JC does not start, once per reason (in the game's log).
function bool Why(name conName, string reason)
{
	if (lastWhy != (string(conName) $ reason))
	{
		lastWhy = string(conName) $ reason;
		Log("UCEd: dialogue" @ conName @ "-" @ reason);
	}
	return False;
}

function name StringToName(string s)
{
	local DeusExPlayer P;

	P = Plr();
	if (P == None || P.rootWindow == None)
		return '';
	return P.rootWindow.StringToName(s);
}

// Events
function bool Near(vector spot, float dist)
{
	local DeusExPlayer P;

	P = Plr();
	return P != None && VSize(P.Location - spot) <= dist;
}

function Goal(name goalName, string text, bool bDone)
{
	local DeusExPlayer P;

	P = Plr();
	if (P == None)
		return;
	if (P.FindGoal(goalName) == None)
		P.AddGoal(goalName, True).SetText(text);
	if (bDone)
		P.GoalCompleted(goalName);
}

function Note(string text)
{
	local DeusExPlayer P;

	P = Plr();
	if (P != None)
		P.AddNote(text, False, True);
}

function Message(string text)
{
	local DeusExPlayer P;

	P = Plr();
	if (P != None)
		P.ClientMessage(text);
}

function TriggerTag(name tagName)
{
	local Actor A;

	foreach AllActors(class'Actor', A, tagName)
		A.Trigger(Self, Plr());
}

function Talk(name actorName, name conName)
{
	local Actor A;
	local DeusExPlayer P;
	local Conversation c;

	P = Plr();
	A = ActorNamed(actorName);
	c = FindCon(A, conName);
	if (P != None && c != None && !Talking())
		P.StartConversation(A, IM_Other, c, False, False);
}

// Talk, for a rule of the map (P5, UCLink "talk"): "" when the dialogue started, else why not: "busy" (the player
// is talking), "missing" (no such character or dialogue here), "unmet" (its own conditions do not hold), "played"
// (it plays once and has played: the game checks that only when it picks the dialogue itself), "refused" (the game
// would not start it). A dialogue not attached yet (a rule as the map starts, before the first Timer) is attached
// first.
function string TalkNow(name actorName, name conName)
{
	local Actor A;
	local DeusExPlayer P;
	local Conversation c;

	P = Plr();
	if (P == None)
		return "missing";
	if (Talking())
		return "busy";
	A = ActorNamed(actorName);
	if (A == None)
		return "missing";
	c = FindCon(A, conName);
	if (c == None)
	{
		SetupStory();
		c = FindCon(A, conName);
	}
	if (c == None)
		return "missing";
	if (!P.CheckFlagRefs(c.flagRefList))
		return "unmet";
	if (c.bDisplayOnce && GetF(StringToName(string(conName) $ "_Played")))
		return "played";
	if (!P.StartConversation(A, IM_Other, c, False, False))
		return "refused";
	return "";
}

// What a rule of the map asks the Story (P5, UCLink "talk" and "infolink"): to start the dialogue id, to play the
// InfoLink id. The map's own story (UCEd_<map>, story.py) answers: "" done, or why not ("busy", "missing", "heard":
// an InfoLink heard once already). Any other: "nostory", it is not the one.
function string RunStoryAction(string verb, string id)
{
	return "nostory";
}

// The rules "When the dialogue ... has ended" (P5): the map's own story (TickEnds, story.py) watches each of its
// dialogues here, slot i. The game notes when a conversation ends in its lastPlayedTime (ConPlayBase.SetPlayedFlag,
// not for one cut short), so a dialogue that plays again ends again. Its end triggers the Tag of those rules
// (UCD_<id>). A conversation attached again (after a load) is a new one: taken as it is, not as an end.
function TickEnds();

function EndWatch(int i, name actorName, name conName, name endTag)
{
	local Conversation c;
	local Actor A;

	if (i < 0 || i >= ArrayCount(endWho))
		return;
	if (endWho[i] == None || endWho[i].bDeleteMe)
	{
		endWho[i] = ActorNamed(actorName);
		if (endWho[i] == None)
			return;
	}
	c = FindCon(endWho[i], conName);
	if (c == None)
		return;
	if (c != endCon[i])
	{
		endCon[i] = c;
		endSeen[i] = c.lastPlayedTime;
		return;
	}
	if (c.lastPlayedTime > endSeen[i])
	{
		endSeen[i] = c.lastPlayedTime;
		Seen(endTag, c.lastPlayedTime);
		foreach AllActors(class'Actor', A, endTag)      // the player ended it: set off by him (UCLink.Who)
			A.Trigger(Plr(), Plr());
	}
}

// An end of the Story (a dialogue's, an InfoLink heard: its Tag) at game time t, for the rules' "Wait until" steps
// (UCLink.StorySeen). Its slot, else a free one, else the oldest.
function Seen(name tag, float t)
{
	local int i, k;

	if (tag == '')
		return;
	k = -1;
	for (i = 0; i < ArrayCount(seenTag); i++)
	{
		if (seenTag[i] == tag)
		{
			k = i;
			break;
		}
		if (k < 0 && seenTag[i] == '')
			k = i;
	}
	if (k < 0)
	{
		k = 0;
		for (i = 1; i < ArrayCount(seenTag); i++)
			if (seenTime[i] < seenTime[k])
				k = i;
	}
	seenTag[k] = tag;
	seenTime[k] = t;
}

// when the end named by tag ("UCD_d1", "UCI_i1") was last seen; -1: not yet
function float SeenAt(string tag)
{
	local int i;

	for (i = 0; i < ArrayCount(seenTag); i++)
		if (seenTag[i] != '' && string(seenTag[i]) ~= tag)
			return seenTime[i];
	return -1;
}

// ---------------------------------------------------------------- actions on characters
function ScriptedPawn Pawned(name n)
{
	local ScriptedPawn sp;

	sp = ScriptedPawn(ActorNamed(n));
	if (sp == None || sp.Health <= 0)
		return None;
	return sp;
}

// JC could see this place (line of sight from his eyes, wherever he is looking).
function bool JCSees(vector spot)
{
	local DeusExPlayer P;

	P = Plr();
	return P != None && FastTrace(spot, P.Location + vect(0,0,1) * P.BaseEyeHeight);
}

// Walks or runs to a point (on the floor below it), then stays there.
function NpcGo(name n, vector spot, bool bRun)
{
	local ScriptedPawn sp;
	local UCMark mark;
	local name markTag;
	local vector hitLoc, hitNormal;

	sp = Pawned(n);
	if (sp == None || !sp.bInWorld)
		return;
	class'UCSeatOrder'.static.Cancel(sp);
	if (Trace(hitLoc, hitNormal, spot - vect(0,0,2000), spot, False) != None)
		spot = hitLoc + vect(0,0,1) * sp.CollisionHeight;
	markTag = StringToName("UCEdGo_" $ n);
	foreach AllActors(class'UCMark', mark, markTag)
		mark.Destroy();
	Spawn(class'UCMark',, markTag, spot);
	RememberGo(n, spot, bRun);
	Log("UCEd:" @ n @ "goes to" @ spot @ "running" @ bRun);
	if (bRun)
		sp.SetOrders('RunningTo', markTag, True);
	else
		sp.SetOrders('GoingTo', markTag, True);
}

// The same on the walkable area (UCNavMesh, UCNavRoute): the way a man would walk, without path nodes. With no
// walkable area in the map, or no way on it, the old way (NpcGo, on the path nodes).
function NpcWalk(name n, vector spot, bool bRun)
{
	local ScriptedPawn sp;
	local vector hitLoc, hitNormal;

	sp = Pawned(n);
	if (sp == None || !sp.bInWorld)
		return;
	class'UCSeatOrder'.static.Cancel(sp);
	if (Trace(hitLoc, hitNormal, spot - vect(0,0,2000), spot, False) != None)
		spot = hitLoc + vect(0,0,1) * sp.CollisionHeight;
	if (class'UCNavRoute'.static.Send(sp, spot, bRun, StringToName("UCEdGo_" $ n)))
		RememberGo(n, spot, bRun);
	else
		NpcGo(n, spot, bRun);
}

// ---------------------------------------------------------------- walks that survive a save
// The mark a character walks to (UCMark) and his route (UCNavRoute) are transient: after a load (or back in a
// map already visited) they are gone, and he would stand with orders to nothing. The walk is kept here, in the
// saved story or rule that sent him, and sent again (TickGoes); UCLink.Arrived reads it meanwhile.
function RememberGo(name n, vector spot, bool bRun)
{
	local UCEditorStory S;
	local int i, live;

	foreach AllActors(class'UCEditorStory', S)       // a newer walk replaces any older one, whoever sent it
		S.ForgetGo(n);
	i = FreeGo(live);
	if (live != 0)
		Log("UCEd: too many walks at once:" @ goWho[i] @ "is not sent again after a load");
	goWho[i] = n;
	goSpot[i] = spot;
	goRun[i] = byte(bRun);
}

// A slot for a walk: a free one (no character looked up), else one whose character is gone or has other orders,
// else one whose character got there, else the first: live 1, a walk in progress is given up (an int: UnrealScript
// takes no bool as an out parameter).
function int FreeGo(out int live)
{
	local ScriptedPawn sp;
	local int i, there;

	live = 0;
	for (i = 0; i < ArrayCount(goWho); i++)
		if (goWho[i] == '')
			return i;
	there = -1;
	for (i = 0; i < ArrayCount(goWho); i++)
	{
		sp = Pawned(goWho[i]);
		if (sp == None || sp.Health <= 0 || !sp.bInWorld || sp.OrderTag != StringToName("UCEdGo_" $ goWho[i])
			|| (sp.Orders != 'GoingTo' && sp.Orders != 'RunningTo'))
			return i;
		if (there < 0 && !sp.IsInState('GoingTo') && !sp.IsInState('RunningTo') && AtSpot(sp, goSpot[i]))
			there = i;
	}
	if (there >= 0)
		return there;
	live = 1;
	return 0;
}

function ForgetGo(name n)
{
	local int i;

	for (i = 0; i < ArrayCount(goWho); i++)
		if (goWho[i] == n)
			goWho[i] = '';
}

// where n was sent last (by this story or rule)
function bool SentTo(name n, out vector spot)
{
	local int i;

	for (i = 0; i < ArrayCount(goWho); i++)
		if (goWho[i] == n && n != '')
		{
			spot = goSpot[i];
			return True;
		}
	return False;
}

// where n was sent last, by any story or rule
function bool SentToAny(name n, out vector spot)
{
	local UCEditorStory S;

	foreach AllActors(class'UCEditorStory', S)
		if (S.SentTo(n, spot))
			return True;
	return False;
}

// sp stands at the place (UCLink.Arrived)
function bool AtSpot(ScriptedPawn sp, vector spot)
{
	return VSize((sp.Location - spot) * vect(1,1,0)) <= sp.CollisionRadius + 48 && Abs(sp.Location.Z - spot.Z) < 80;
}

function TickGoes()
{
	local ScriptedPawn sp;
	local UCMark mark;
	local name markTag;
	local int i;
	local bool bMark;

	for (i = 0; i < ArrayCount(goWho); i++)
		if (goWho[i] != '')
		{
			sp = Pawned(goWho[i]);
			markTag = StringToName("UCEdGo_" $ goWho[i]);
			if (sp == None || sp.Health <= 0 || !sp.bInWorld || sp.OrderTag != markTag
				|| (sp.Orders != 'GoingTo' && sp.Orders != 'RunningTo'))
			{
				goWho[i] = '';            // there, gone, or other orders since
				continue;
			}
			bMark = False;
			foreach AllActors(class'UCMark', mark, markTag)
				bMark = True;
			if (bMark)
				continue;
			// busy (fighting, fleeing, hit...): not now; he goes back to his orders later, and is sent then
			if (!sp.IsInState('GoingTo') && !sp.IsInState('RunningTo') && !sp.IsInState('Standing'))
				continue;
			if (AtSpot(sp, goSpot[i]))    // there, or nearly: his mark again, and his orders find it (FindOrderActor)
			{
				Spawn(class'UCMark',, markTag, goSpot[i]);
				if (!sp.IsInState('Standing'))
					sp.SetOrders(sp.Orders, markTag, True);
			}
			else
			{
				Log("UCEd:" @ goWho[i] @ "is sent again to" @ goSpot[i] @ "(after a load)");
				NpcWalk(goWho[i], goSpot[i], goRun[i] != 0);
			}
		}
}

// A specific seat, by actor name, without changing its legacy Tag or Event.
function bool NpcSit(name n, name chairName)
{
    return class'UCSeatOrder'.static.Send(Pawned(n), Seat(ActorNamed(chairName)));
}

function bool NpcStandUp(name n)
{
    return class'UCSeatOrder'.static.Send(Pawned(n), None, True);
}

// Standing, Wandering, Following (JC), Attacking (JC).
function NpcOrders(name n, name orders)
{
	local ScriptedPawn sp;

	sp = Pawned(n);
	if (sp != None && sp.bInWorld)
	{
		class'UCSeatOrder'.static.Cancel(sp);
		Log("UCEd:" @ n @ "orders" @ orders);
		sp.SetOrders(orders, '', True);
	}
}

function NpcFriend(name n)
{
	local ScriptedPawn sp;

	sp = Pawned(n);
	if (sp == None)
		return;
	sp.ChangeAlly('Player', 1.0, True);
	if (sp.bInWorld && (sp.IsInState('Attacking') || sp.IsInState('Seeking') || sp.IsInState('Alerting')
		|| sp.IsInState('Fleeing') || sp.Orders == 'Attacking'))
		sp.SetOrders('Standing', '', True);
}

// ---------------------------------------------------------------- factions (the game's alliances)
// Every living member of a faction changes its attitude towards another faction ('Player' = JC):
// level 1 friendly, 0 neutral, -1 hostile. bFixed: it never changes again by itself (the game's
// bPermanent: attacks do not agitate it). Hostile members attack JC when they see him.
function FactionTowards(name faction, name other, float level, bool bFixed)
{
	local ScriptedPawn sp;
	local int n;

	foreach AllActors(class'ScriptedPawn', sp)
		if (sp.Alliance == faction && sp.Health > 0)
		{
			sp.ChangeAlly(other, level, bFixed);
			if (other == 'Player' && level >= 0 && sp.bInWorld && (sp.IsInState('Attacking')
				|| sp.IsInState('Seeking') || sp.IsInState('Alerting') || sp.Orders == 'Attacking'))
				sp.SetOrders('Standing', '', True);
			n++;
		}
	Log("UCEd: faction" @ faction @ "towards" @ other @ level @ "fixed" @ bFixed @ "(" $ n @ "characters)");
}

// One character turns hostile to JC: he attacks when he sees him (bAttackNow: at once, wherever JC
// is). bAlone: he leaves his faction first (a faction of his own), so when JC fights back his former
// friends neither defend him nor fight him (in the game, friends of someone who is attacked turn on
// the attacker); without it, his faction may join in, as in the game.
function NpcHostile(name n, bool bAttackNow, bool bAlone)
{
	local ScriptedPawn sp;

	sp = Pawned(n);
	if (sp == None)
		return;
	if (bAlone)
	{
		// his own faction, and no calls for help: in the game every character treats neutrals as
		// friends (bLikesNeutral) and helps a friend in distress (an attacker sends distress)
		Isolate(sp);
		sp.bEmitDistress = False;
	}
	sp.ChangeAlly('Player', -1.0, True);
	if (bAttackNow) class'UCSeatOrder'.static.Cancel(sp);
	if (bAttackNow && sp.bInWorld)
		sp.SetOrders('Attacking', '', True);
	Log("UCEd:" @ n @ "hostile to JC, attack now" @ bAttackNow $ ", alone" @ bAlone @ "(faction" @ sp.Alliance $ ")");
}

function NpcNeutral(name n)
{
	local ScriptedPawn sp;

	sp = Pawned(n);
	if (sp == None)
		return;
	sp.ChangeAlly('Player', 0.0, False);
	if (sp.bInWorld && (sp.IsInState('Attacking') || sp.IsInState('Seeking') || sp.IsInState('Alerting')
		|| sp.IsInState('Fleeing') || sp.Orders == 'Attacking'))
		sp.SetOrders('Standing', '', True);
}

// A faction of his own: neutral and fixed with his former faction, both ways.
function Isolate(ScriptedPawn sp)
{
	local ScriptedPawn other;
	local name old, own;

	old = sp.Alliance;
	own = StringToName("UCEdAlone_" $ sp.Name);
	if (old == own || own == '')
		return;
	sp.SetAlliance(own);
	sp.ChangeAlly(own, 1.0, True);
	if (old != '' && old != 'None')
	{
		sp.ChangeAlly(old, 0.0, True);
		foreach AllActors(class'ScriptedPawn', other)
			if (other != sp && other.Alliance == old)
				other.ChangeAlly(own, 0.0, True);
	}
}

// A character joins another faction (and is friendly to it for good).
function NpcJoin(name n, name faction)
{
	local ScriptedPawn sp;

	sp = Pawned(n);
	if (sp == None)
		return;
	sp.SetAlliance(faction);
	sp.ChangeAlly(faction, 1.0, True);
	Log("UCEd:" @ n @ "joins the faction" @ faction);
}

// At least one living member of the faction is hostile to JC (shot at, or turned by the story).
function bool FactionHostile(name faction)
{
	local ScriptedPawn sp;

	foreach AllActors(class'ScriptedPawn', sp)
		if (sp.Alliance == faction && sp.Health > 0 && sp.GetAllianceType('Player') == ALLIANCE_Hostile)
			return True;
	return False;
}

// Characters never vanish or pop up in view: they wait until JC cannot see them.
// A newer order for n, given by another rule or by the Story, replaces the one waiting here (Hide, Show).
function ForgetHideShow(name n)
{
	local int i;

	for (i = 0; i < ArrayCount(hideList); i++)
		if (hideList[i] == n)
			hideList[i] = '';
	for (i = 0; i < ArrayCount(showList); i++)
		if (showList[i] == n)
			showList[i] = '';
}

function Hide(name n)
{
	local UCEditorStory S;
	local int i;

	foreach AllActors(class'UCEditorStory', S)
		if (S != Self)
			S.ForgetHideShow(n);

	for (i = 0; i < ArrayCount(showList); i++)
		if (showList[i] == n)
			showList[i] = '';
	for (i = 0; i < ArrayCount(hideList); i++)
		if (hideList[i] == n)
			return;
	for (i = 0; i < ArrayCount(hideList); i++)
		if (hideList[i] == '')
		{
			hideList[i] = n;
			return;
		}
}

function Show(name n)
{
	local UCEditorStory S;
	local int i;

	foreach AllActors(class'UCEditorStory', S)
		if (S != Self)
			S.ForgetHideShow(n);

	for (i = 0; i < ArrayCount(hideList); i++)
		if (hideList[i] == n)
			hideList[i] = '';
	for (i = 0; i < ArrayCount(showList); i++)
		if (showList[i] == n)
			return;
	for (i = 0; i < ArrayCount(showList); i++)
		if (showList[i] == '')
		{
			showList[i] = n;
			return;
		}
}

function TickHideShow()
{
	local ScriptedPawn sp;
	local int i;

	for (i = 0; i < ArrayCount(hideList); i++)
		if (hideList[i] != '')
		{
			sp = Pawned(hideList[i]);
			if (sp == None || !sp.bInWorld)
				hideList[i] = '';
			else if (!JCSees(sp.Location) && !JCSees(sp.Location + vect(0,0,1) * sp.BaseEyeHeight))
			{
				Log("UCEd:" @ sp.Name @ "leaves (JC does not see him)");
				sp.LeaveWorld();
				hideList[i] = '';
			}
		}
	for (i = 0; i < ArrayCount(showList); i++)
		if (showList[i] != '')
		{
			sp = Pawned(showList[i]);
			if (sp == None || sp.bInWorld)
				showList[i] = '';
			else if (!JCSees(sp.WorldPosition) && !JCSees(sp.WorldPosition + vect(0,0,1) * sp.BaseEyeHeight))
			{
				Log("UCEd:" @ sp.Name @ "comes back (JC does not see the place)");
				sp.EnterWorld();
				showList[i] = '';
			}
		}
}

// ---------------------------------------------------------------- doors, maps
// A door opens and shuts as when JC uses it: through the state of the mover (its Open: and Close:
// code), so it plays its sounds, triggers its Event when it has opened (a DoOpen() alone does not:
// Mover.FinishedOpening is called by that code) and, if it is timed, shuts again by itself. A door
// in no such state just moves.
function bool DoorState(DeusExMover M)
{
	return M.InitialState != '' && M.IsInState(M.InitialState) && (M.InitialState == 'TriggerOpenTimed'
		|| M.InitialState == 'TriggerToggle' || M.InitialState == 'TriggerControl' || M.InitialState == 'TriggerPound'
		|| M.InitialState == 'BumpOpenTimed' || M.InitialState == 'BumpButton' || M.InitialState == 'StandOpenTimed');
}

function DoorOpen(DeusExMover M)
{
	if (M.bDestroyed)
		return;
	M.bLocked = False;
	if (M.KeyNum != 0 || M.bInterpolating)
		return;
	Log("UCEd: door" @ M.Name @ "opens (" $ M.GetStateName() $ ")");
	// a rule opens it for JC: a door that opens away from who opens it (UCDoorMover) has someone to turn from
	M.Instigator = GetPlayerPawn();
	if (DoorState(M))
		M.GotoState(M.InitialState, 'Open');
	else
		M.DoOpen();
}

function DoorShut(DeusExMover M)
{
	if (M.bDestroyed || (M.KeyNum == 0 && !M.bInterpolating))
		return;
	Log("UCEd: door" @ M.Name @ "shuts (" $ M.GetStateName() $ ")");
	if (DoorState(M))
		M.GotoState(M.InitialState, 'Close');
	else
		M.DoClose();
}

// 0 open, 1 close, 2 lock, 3 unlock, 4 blow up
function DoorDo(name n, int what)
{
	local DeusExMover m;

	m = DeusExMover(ActorNamed(n));
	if (m == None || m.bDestroyed)
		return;
	Log("UCEd: door" @ n @ "action" @ what @ "position" @ m.KeyNum);
	switch (what)
	{
		case 0:
			DoorOpen(m);
			break;
		case 1:
			DoorShut(m);
			break;
		case 2:
			m.bLocked = True;
			break;
		case 3:
			m.bLocked = False;
			break;
		case 4:
			m.FragmentClass = class'MetalFragment';
			m.NumFragments = 12;
			m.FragmentSpread = 48;
			m.FragmentScale = 1.5;
			m.bDrawExplosion = True;
			m.BlowItUp(None);
			break;
	}
}

function TravelTo(string url)
{
	local DeusExPlayer P;
	local UCCutscene C;

	foreach AllActors(class'UCCutscene', C)       // JC back to himself before he leaves
		if (C.bPlaying)
			C.Finish(False, True);
	P = Plr();
	if (P != None)
		Level.Game.SendPlayer(P, url);
}

// An InfoLink (UCEdInfoLink): None when it was already heard and plays only once. The heard
// flag is set now, at the start: an interrupted InfoLink counts as heard, as in the game.
function bool TutorialGuidance(string caller)
{
	local DeusExLevelInfo info;

	if (!(caller ~= "EliasHale"))
		return False;
	foreach AllActors(class'DeusExLevelInfo', info)
		if (info.mapName ~= "00_DeusEdix_Tutorial")
			return True;
	return False;
}

function UCEdInfoLink InfoLink(name heardFlag, bool bOnce, string caller, string callerName)
{
	local UCEdInfoLink s, old;
	local bool bGuidance;

	if (bOnce && GetF(heardFlag))
		return None;
	SetF(heardFlag, True);
	bGuidance = TutorialGuidance(caller);
	if (bGuidance)
		foreach AllActors(class'UCEdInfoLink', old)
			if (!old.bDeleteMe && old.caller ~= caller)
				old.CancelGuidance();
	s = Spawn(class'UCEdInfoLink');
	if (s != None)
	{
		s.caller = caller;
		s.callerName = callerName;
		s.bQuickStart = bGuidance;
	}
	return s;
}

// ---------------------------------------------------------------- the conditions of the rules and the Story
// One condition as the editor writes it (conditions.py): "flag|Name|1", "item|DeusEx.Multitool|1", "alive|Guard1|1",
// "skill|SkillLockpicking|2", "count|Name|>=|3", "credits|>=|100", and the player's own (P9 slice 2): "health|<|30",
// "energy|<|20", "skillpoints|>=|2000", "aug|AugSpeed|on|0|1" (has / on / level N or more), "water|1", "zone|Pool|1",
// "items|DeusEx.DeusExWeapon|>=|1" (things of a kind). Does it hold now?
function bool Holds(string c)
{
	local string kind;
	local DeusExPlayer P;
	local vector spot;

	kind = Field(c, 0);
	P = Plr();
	if (kind == "flag")
		return GetF(StringToName(Field(c, 1))) == (Field(c, 2) != "0");
	if (kind == "item")                                     // item|DeusEx.NanoKey|1|EastCage: a key of the keyring
		return HasItem(Field(c, 1), Field(c, 3)) == (Field(c, 2) != "0");
	if (kind == "alive")                                    // alive: not killed, not knocked out (Dead)
		return !Dead(StringToName(Field(c, 1))) == (Field(c, 2) != "0");
	if (kind == "skill")
		return SkillLevel(Field(c, 1)) >= int(Field(c, 2));
	if (kind == "count")
		return Compare(GetI(StringToName(Field(c, 1))), Field(c, 2), NumberOf(Field(c, 3)));
	if (kind == "credits")
		return P != None && Compare(P.Credits, Field(c, 1), NumberOf(Field(c, 2)));
	if (kind == "near")                                     // the player within Field 4 units of the point x|y|z
	{
		spot.X = float(Field(c, 1));
		spot.Y = float(Field(c, 2));
		spot.Z = float(Field(c, 3));
		return Near(spot, float(Field(c, 4))) == (Field(c, 5) != "0");
	}
	if (kind == "health")
		return P != None && Compare(P.Health, Field(c, 1), NumberOf(Field(c, 2)));
	if (kind == "energy")                                   // a float in the game: its whole part, as the HUD shows it
		return P != None && Compare(int(P.Energy), Field(c, 1), NumberOf(Field(c, 2)));
	if (kind == "skillpoints")
		return P != None && Compare(P.SkillPointsAvail, Field(c, 1), NumberOf(Field(c, 2)));
	if (kind == "aug")
		return P != None && AugHolds(P, Field(c, 1), Field(c, 2), int(Field(c, 3))) == (Field(c, 4) != "0");
	if (kind == "water")                                    // where the player is: a water zone (a pool, the sea)
		return P != None && (P.Region.Zone != None && P.Region.Zone.bWaterZone) == (Field(c, 1) != "0");
	if (kind == "zone")                                     // the zone's name, any case (the build may lower it)
		return P != None && (P.Region.Zone != None && string(P.Region.Zone.Name) ~= Field(c, 1)) == (Field(c, 2) != "0");
	if (kind == "items")
		return P != None && Compare(ItemsOf(P, Field(c, 1)), Field(c, 2), NumberOf(Field(c, 3)));
	LogicLine("bad|" $ MapName() $ "||" $ c);               // a condition this version of the classes does not know
	return False;
}

// a < b, a >= b...: op as the editor writes it (conditions.OPS)
function bool Compare(int a, string op, int b)
{
	switch (op)
	{
	case "<":
		return a < b;
	case "<=":
		return a <= b;
	case "==":
		return a == b;
	case "!=":
		return a != b;
	case ">=":
		return a >= b;
	case ">":
		return a > b;
	}
	return False;
}

// JC's level in a skill of the game (DeusEx.<skillName>): 0 untrained to 3 master, -1 when it is not one
function int SkillLevel(string skillName)
{
	local DeusExPlayer P;
	local class<Skill> cls;

	P = Plr();
	cls = class<Skill>(DynamicLoadObject("DeusEx." $ skillName, class'Class', True));
	if (P == None || P.SkillSystem == None || cls == None)
		return -1;
	return P.SkillSystem.GetSkillLevel(cls);
}

// A number of the rules (P9 slice 5): "3", or "=" and a formula's tokens in reverse Polish as formula.py writes them
// ("=@Alarms,1,+"): whole numbers, counters (@Name), + - * / %, ~ a minus in front. Worked out on a stack of its own,
// never run as code; a division by 0 gives 0, as the editor's Try it. $ is Value: the number the output that set the
// rule off came with (CameWith, P8 slice 5b).
function int NumberOf(string s)
{
	local int st[8];
	local int n, i, a, b;
	local string t;

	if (Left(s, 1) != "=")
		return int(s);
	s = Mid(s, 1) $ ",";
	while (s != "")
	{
		i = InStr(s, ",");
		t = Left(s, i);
		s = Mid(s, i + 1);
		if (t == "~")
		{
			if (n > 0)
				st[n - 1] = -st[n - 1];
		}
		else if (t == "+" || t == "-" || t == "*" || t == "/" || t == "%")
		{
			if (n < 2)
				return 0;
			a = st[n - 2];
			b = st[n - 1];
			n--;
			if (t == "+")
				a = a + b;
			else if (t == "-")
				a = a - b;
			else if (t == "*")
				a = a * b;
			else if (b == 0)
				a = 0;
			else if (t == "/")
				a = a / b;
			else
				a = a - (a / b) * b;
			st[n - 1] = a;
		}
		else if (t != "" && n < ArrayCount(st))
		{
			if (Left(t, 1) == "@")
				st[n] = GetI(StringToName(Mid(t, 1)));
			else if (t == "$")
				st[n] = CameWith;
			else
				st[n] = int(t);
			n++;
		}
		else if (t != "")
			return 0;
	}
	if (n == 0)
		return 0;
	return st[n - 1];
}

// a counter: the game's integer flags (the rules' action "count")
function int GetI(name f)
{
	local DeusExPlayer P;

	P = Plr();
	if (P == None || P.FlagBase == None || f == '')
		return 0;
	return P.FlagBase.GetInt(f);
}

function SetI(name f, int v)
{
	local DeusExPlayer P;

	P = Plr();
	if (P != None && P.FlagBase != None && f != '')
		P.FlagBase.SetInt(f, v,, 99);
}

// field n (0 first) of a text whose fields are separated by |: the rules' actions and conditions
function string Field(string s, int n)
{
	local int i;

	while (n > 0)
	{
		i = InStr(s, "|");
		if (i < 0)
			return "";
		s = Mid(s, i + 1);
		n--;
	}
	i = InStr(s, "|");
	if (i >= 0)
		return Left(s, i);
	return s;
}

// ---------------------------------------------------------------- the logic log (the editor's Console, editor/LOGIC.md)
// one line of what the logic does, "kind|map|...", under the log tag the Console looks for
static function LogicLine(string line)
{
	Log(line, 'DeusEdixLogic');
}

// the map's name as the game knows it (its DeusExLevelInfo)
function string MapName()
{
	local DeusExLevelInfo info;

	if (mapTitle == "")
		foreach AllActors(class'DeusExLevelInfo', info)
			mapTitle = info.mapName;
	return mapTitle;
}

// ---------------------------------------------------------------- conditions of events
// Dead or knocked out (the body replaces the character).
function bool Dead(name n)
{
	local Actor A;

	A = ActorNamed(n);
	return A == None || (Pawn(A) != None && Pawn(A).Health <= 0);
}

// an augmentation of the player, by its class (or one under it: a mod's own AugSpeed): has it ("has"), has it turned on
// ("on"), has it at a level or more ("level", 1 to 4 as the augmentation screen counts)
function bool AugHolds(DeusExPlayer P, string augName, string how, int level)
{
	local Augmentation a;
	local name n;
	local int guard;

	if (P.AugmentationSystem == None)
		return False;
	n = StringToName(augName);
	for (a = P.AugmentationSystem.FirstAug; a != None && guard < 100; a = a.next)
	{
		guard++;
		if (!a.IsA(n) || !a.bHasIt)
			continue;
		if (how == "on")
			return a.bIsActive;
		if (how == "level")
			return a.CurrentLevel + 1 >= level;
		return True;
	}
	return False;
}

// how many things of a class (or under it: DeusEx.DeusExWeapon, every weapon) the player carries: a stack of pickups
// its copies (three med kits), any other thing one
function int ItemsOf(DeusExPlayer P, string className)
{
	local class<Inventory> cls;
	local Inventory inv;
	local int n, guard;

	cls = class<Inventory>(DynamicLoadObject(className, class'Class', True));
	if (cls == None)
		return 0;
	for (inv = P.Inventory; inv != None && guard < 500; inv = inv.Inventory)
	{
		guard++;
		if (!ClassIsChildOf(inv.Class, cls))
			continue;
		if (DeusExPickup(inv) != None)
			n += Max(1, DeusExPickup(inv).NumCopies);
		else
			n++;
	}
	return n;
}

// a NanoKey picked up goes on the keyring and is destroyed (DeusExPlayer.PickupNanoKey): the keyring has it, the one of
// keyId or (no keyId) any key (26 Nov 2026: "while the player carries NanoKey" was never true)
function bool HasItem(string className, optional string keyId)
{
	local DeusExPlayer P;
	local class<Inventory> cls;

	P = Plr();
	cls = class<Inventory>(DynamicLoadObject(className, class'Class', True));
	if (P == None || cls == None)
		return False;
	if (ClassIsChildOf(cls, class'NanoKey'))
	{
		if (keyId != "")
			return P.KeyRing != None && P.KeyRing.HasKey(StringToName(keyId));
		return P.KeyList != None;
	}
	return P.FindInventoryType(cls) != None;
}

// filled by the generated class
// a cutscene of the editor is playing (UCCutscene): JC is an invisible camera
function bool InCutscene()
{
	local DeusExPlayer P;

	P = Plr();
	return P != None && P.bHidden && P.IsInState('Interpolating');
}

// a cutscene of the editor (from a story event or dialogue)
function PlayCut(name n)
{
	local UCCutscene C;

	foreach AllActors(class'UCCutscene', C)
		if (C.Name == n)
			C.Play();
}

function SetupStory();
function TickStory();
function StartStory();

function Timer()
{
	if (Plr() == None || Plr().FlagBase == None)
		return;
	if (InCutscene())
		return;          // a cutscene of the editor: JC is not really where the camera is (UCCutscene)
	if (bRouteOnly && !GetF('UNATCORouteCommitted'))
		return;
	attachTime -= 0.5;
	if (attachTime <= 0)
	{
		attachTime = 2.0;
		SetupStory();             // attaches only what is missing
	}
	if (!bStarted)
	{
		bStarted = True;
		StartStory();
	}
	TickHideShow();
	TickGoes();
	TickEnds();
	TickStory();
}

// A Logic action in the Story (P5: an event's, a dialogue's or an InfoLink's actions use the rules' verbs): its text as
// a rule's Act ("delay|verb|target|a|b|c...", editor/links.py act_string), done now as a rule does it (UCLink.DoAct).
// One rule with no cause of its own (Tag UCStoryDoer, made when first needed) does them all; the logic log names
// `who` (story:<event, dialogue or InfoLink id>).
function RunAct(string s, string who)
{
	local UCLink doer;

	foreach AllActors(class'UCLink', doer, 'UCStoryDoer')
		if (!doer.bDeleteMe)
			break;
	if (doer == None || doer.bDeleteMe)
		doer = Spawn(class'UCLink',, 'UCStoryDoer');
	if (doer == None)
	{
		LogicLine("fail|" $ MapName() $ "|" $ who $ "|story|" $ s $ "|nodoer");
		return;
	}
	doer.Rule = who;
	doer.DoAct(s);
}

defaultproperties
{
     bRouteOnly=True
     bHidden=True
}
