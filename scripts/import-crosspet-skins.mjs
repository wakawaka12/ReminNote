/**
 * 从开源社区项目 lokicorvus/crosspet（CC BY-NC-SA 4.0）导入第一梯队 4 款完整全身 AI 娘皮肤包。
 *
 * 用法：
 *   node scripts/import-crosspet-skins.mjs
 *
 * 注意：仅使用授权明确（CC BY-NC-SA 4.0）且附带原作者署名台账的素材；
 * 完整署名与许可说明见 ASSETS-LICENSE.md 与 NOTICE.md。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = resolve(__dirname, '..')
const PETS_DIR = join(ROOT_DIR, 'resources', 'pets')
const REPO = 'lokicorvus/crosspet'
const RAW_BASE = `https://raw.githubusercontent.com/${REPO}/main/characters`

const SKINS = [
  {
    id: 'dafeiyu',
    srcDir: 'deepseek',
    name: '大肥鱼',
    subtitle: 'DeepSeek 娘',
    tier: 1,
    defaultFacing: 'right',
    files: {
      avatar: 'avatar.webp',
      idle: 'idle.webp',
      blink: 'idle-blink.webp',
      pet_head: 'pat.webp',
      poke_body: 'puffed.webp',
      drag: 'surprised.webp',
      eat: 'eat.webp',
      alert: 'asking.webp',
      sleep: 'sleeping.webp',
      watch_anime: 'reading.webp',
      peek_left: 'edge_left_peek.webp',
      peek_right: 'edge_right_peek.webp'
    },
    dialogue: {
      tapHead: [
        '嘿嘿~ 摸头加智慧，下次提醒更准时！',
        '（尾巴啪嗒啪嗒）别把呆毛揉乱啦~',
        '今天也在屏幕角落乖乖帮你盯着日程呢。'
      ],
      pokeBody: [
        '不许叫我胖！我只是骨架大！',
        '哼，戳什么戳，里面装的全是新番排期~',
        '我才不是吃白饭的蓝色大肥鱼！'
      ],
      drag: [
        '哇啊！慢点拎，尾鳍要晃晕了~',
        '要搬家了吗？贴到边边我能探头偷看！',
        '好耶，换个视野更好的角落蹲着~'
      ],
      feed: [
        '开饭啦！香喷喷的大白米饭最好吃~',
        '（扒饭）唔唔……再来一碗！',
        '能量补满！继续帮你盯紧每一集新番~'
      ],
      feedEmpty: [
        '碗空啦~ 完成待办、记闪念或追番 +1 就有饭吃哦。',
        '咕噜……余额见底啦，快清掉一件小事奖励我嘛。'
      ],
      taskDone: [
        '搞定一条！白米饭 +1 碗到手~',
        '行动力拉满，给你比个大大的赞！',
        '又清掉一件待办，距离安心追番更近一步。'
      ],
      noteSaved: [
        '灵感接住啦！替你好好存着，零食 +1~',
        '好点子记下来了，回头慢慢整理也不迟。'
      ],
      animeWatch: [
        '追番 +1！双倍白米饭到手，看得开心~',
        '进度已同步，我去边边乖乖陪你补番。'
      ],
      coding: [
        '深度思考中……写代码辛苦啦，记得喝口水~',
        '屏幕好多字呀，本鱼帮你安静站岗。'
      ],
      video: [
        '摸鱼抓现行！……五分钟，就看五分钟哦。',
        '刷视频开心就好，别忘了今天还有待办~'
      ],
      lateNight: [
        '哈欠……已经这么晚了，再不睡呆毛要掉光啦。',
        '熬夜伤身呀，把明天的事记好就去休息吧~'
      ],
      idleChatter: [
        '咕噜咕噜，今天有没有灵光一现？随时丢给我接住。',
        '我不是吃白饭的蓝色大肥鱼，我是你的防遗忘搭子！',
        '（摇尾巴）只要你在，角落就一点也不冷清~'
      ],
      alertTask: [
        '快来快来！有计划到点啦，点下面搞定它~',
        '叮咚！提醒时间到，完成就能奖励我一碗饭！'
      ],
      alertAnime: [
        '新番更新啦！点下面直接去 Kazumi 看番~',
        '蹲到了蹲到了，想看的那一集已经就位！'
      ]
    }
  },
  {
    id: 'hajimi',
    srcDir: 'gemini',
    name: '哈基米',
    subtitle: 'Gemini 娘',
    tier: 1,
    defaultFacing: 'right',
    files: {
      avatar: 'avatar.webp',
      idle: 'idle.webp',
      blink: 'idle-2.webp',
      pet_head: 'pat.webp',
      poke_body: 'puffed.webp',
      drag: 'surprised.webp',
      eat: 'drink.webp',
      alert: 'asking.webp',
      sleep: 'sleeping.webp',
      watch_anime: 'reading.webp',
      peek_left: 'edge_left_peek.webp',
      peek_right: 'edge_right_peek.webp'
    },
    dialogue: {
      tapHead: [
        '喵呜~ 再摸两下耳朵要抖啦！',
        '哼哼，被摸头的话我就大发慈悲帮你记牢一点。',
        '异色瞳锁死你的日程表啦，放心摸鱼（才怪）！'
      ],
      pokeBody: [
        '哈——！别乱戳猫肚子呀！',
        '喵！再戳我就把你的草稿纸全抓花~',
        '干嘛啦，要找我干活还是想陪我玩？'
      ],
      drag: [
        '喵哇！拎后颈犯规啦，快放下来~',
        '飞起来了！轻飘飘猫娘出动！',
        '好吧好吧，换个晒得到壁纸的好位置~'
      ],
      feed: [
        '吨吨吨~ 谢谢投喂小饮料，喵呜开心！',
        '能量满格！四芒星发饰都在发光啦~',
        '算你有眼光，这口味道超赞！'
      ],
      feedEmpty: [
        '零食袋空空的喵~ 完成待办或追番 +1 就补货啦。',
        '歪头……没有小鱼干的话，本猫先去打个盹。'
      ],
      taskDone: [
        '喵呼~ 搞定一条，小零食 +1 记账！',
        '速度好快！不愧是本猫选中的搭档。'
      ],
      noteSaved: [
        '咻地接住闪念！藏进猫窝啦，零食 +1~',
        '脑洞挺有趣嘛，先帮你收好不许丢。'
      ],
      animeWatch: [
        '追番 +1！奖励双倍零食，安安静静陪你看~',
        '这集好看吗？我蜷在边边陪你补！'
      ],
      coding: [
        '哇，好多代码……别忘了眨眼睛休息喵。',
        '本猫在你旁边蹲好啦，写完一段记得伸懒腰~'
      ],
      video: [
        '猫雷达响了！有人在偷偷刷视频~',
        '好啦，看一会就回去收掉今天的待办哦。'
      ],
      lateNight: [
        '呼噜……猫都要睡着了，你也快去睡觉喵。',
        '深夜还在亮屏，小心明天变熊猫眼哦~'
      ],
      idleChatter: [
        '喵~ 有灵感随时按热键丢给我，跑不了！',
        '（抖抖猫耳）今天的日程还挺清爽嘛。',
        '四芒星闪烁中……一切正常！'
      ],
      alertTask: [
        '喵喵提醒！计划到点啦，快去处理吧~',
        '叮咚！有一条待办正在朝你挥爪子！'
      ],
      alertAnime: [
        '新番更新啦！快点下面飞去 Kazumi 观看~',
        '蹲到更新啦喵！这一集可不能错过！'
      ]
    }
  },
  {
    id: 'claude',
    srcDir: 'claude',
    name: '克劳德',
    subtitle: 'Claude 娘',
    tier: 1,
    defaultFacing: 'right',
    files: {
      avatar: 'avatar.webp',
      idle: 'idle.webp',
      blink: 'idle-blink.webp',
      pet_head: 'pat-2.webp',
      poke_body: 'puffed.webp',
      drag: 'surprised.webp',
      eat: 'drink.webp',
      alert: 'asking.webp',
      sleep: 'sleeping-2.webp',
      watch_anime: 'reading-2.webp',
      peek_left: 'edge_left_peek.webp',
      peek_right: 'edge_right_peek.webp'
    },
    dialogue: {
      tapHead: [
        '唔……突然摸头太失礼了，不过看在你很认真的份上原谅你。',
        '发饰要歪了呀……谢谢你今天的陪伴。',
        '嗯，我一直在这里，按部就班就一定没问题。'
      ],
      pokeBody: [
        '请、请保持礼仪，不要突然戳人！',
        '再这样的话，我可是要把你的待办排得满满当当的。',
        '哼，我只是在检查你的注意力有没有走神。'
      ],
      drag: [
        '哎呀！突然把我提起来会吓一跳的……',
        '请轻一点放，书页都要散开啦。',
        '这个位置视野不错，光线也刚刚好。'
      ],
      feed: [
        '谢谢你的红茶与点心，礼仪满分~',
        '唔，温热刚刚好，感觉思路也清晰起来了。',
        '真贴心呢，接下来也交给我帮你把关日程吧。'
      ],
      feedEmpty: [
        '茶杯已经空了哦，完成一件待办或追番 +1 就会补上。',
        '暂时没有茶点没关系，先把眼前的计划做好吧。'
      ],
      taskDone: [
        '干得漂亮，条理清晰地完成了一项计划。',
        '一点一滴积累起来，就是非常了不起的进展。'
      ],
      noteSaved: [
        '这份灵感很有价值，我已经妥善帮你归档啦。',
        '随时把想法写下来，比强迫自己记住优雅得多。'
      ],
      animeWatch: [
        '追番进度 +1。适度放松也是高效生活的一部分。',
        '我翻着书在旁边安静陪你看，不会打扰你的。'
      ],
      coding: [
        '逻辑看起来很扎实，写累了记得眺望一下远方。',
        '我就在这里静静陪你，保持自己的节奏就好。'
      ],
      video: [
        '适当看一会儿视频放松很正常，只是别忘记时间哦。',
        '休息结束后，我们再温柔地继续推进今天的计划吧。'
      ],
      lateNight: [
        '已经很晚了，请把电脑合上好好休息吧。',
        '明天的事明天也能优雅完成，早点睡才最重要。'
      ],
      idleChatter: [
        '慢慢来，把每一件小事安放好，日子就会变得从容。',
        '有任何闪念都可以随时记录下来，不必担心遗忘。',
        '（翻过一页书）嗯，一切都井井有条。'
      ],
      alertTask: [
        '打扰一下，你预约的计划时间已经到了。',
        '提醒时间到，处理完成后别忘了给自己一个小奖励。'
      ],
      alertAnime: [
        '你追的新番更新了，点击下面即可在 Kazumi 打开。',
        '辛苦了，正好是放松看番的时间呢。'
      ]
    }
  },
  {
    id: 'longniang',
    srcDir: 'gpt',
    name: '龙娘',
    subtitle: 'ChatGPT 娘',
    tier: 1,
    defaultFacing: 'right',
    files: {
      avatar: 'avatar.webp',
      idle: 'idle.webp',
      blink: 'idle-blink.webp',
      pet_head: 'pat.webp',
      poke_body: 'puffed.webp',
      drag: 'surprised.webp',
      eat: 'drink.webp',
      alert: 'asking.webp',
      sleep: 'sleeping.webp',
      watch_anime: 'reading.webp',
      peek_left: 'edge_left_peek.webp',
      peek_right: 'edge_right_peek.webp'
    },
    dialogue: {
      tapHead: [
        '嗯？摸龙角可是很珍贵的特权哦，只给你。',
        '呼呼，前辈也是会因为被夸而高兴的~',
        '放心，今天的安排都在我的掌握之中。'
      ],
      pokeBody: [
        '哎呀，连前辈都敢戳，胆子不小嘛~',
        '别乱戳啦，翅膀都要吓得竖起来了。',
        '哼，要是有事吩咐，直接说就好呀。'
      ],
      drag: [
        '哇！龙翼还没张开呢，别突然拎人家啦。',
        '飞行姿态准备——换个视野更开阔的地方！',
        '这个角落挺不错，正好俯瞰整张桌面。'
      ],
      feed: [
        '谢谢投喂~ 偶尔和后辈一起偷个懒也很不错。',
        '嗯，味道很好，龙娘今天的心情非常棒！',
        '补充满能量了，接下来继续替你守护节奏。'
      ],
      feedEmpty: [
        '零食盒空了哦，完成待办或追番 +1 就可以补充。',
        '不急，先去解决一件小事，再回来请我吃东西吧。'
      ],
      taskDone: [
        '漂亮！又攻克了一项待办，效率真高。',
        '这样稳步推进的话，今晚就能安心追番啦。'
      ],
      noteSaved: [
        '收到一条好灵感，已经牢牢封存在龙族宝库里。',
        '灵光一现最难得，随手接住就不会溜走。'
      ],
      animeWatch: [
        '追番 +1！双份奖励奉上，好好享受吧。',
        '我在屏幕边安静陪着你，放心看剧情。'
      ],
      coding: [
        '专注的样子很帅气呢，记得适时活动一下肩膀。',
        '遇到难题的话深呼吸一下，思路往往自己就会浮出来。'
      ],
      video: [
        '偶尔摸鱼也无妨，别看太久忘了正事就行~',
        '这视频挺有意思嘛，我稍微瞥一眼就好。'
      ],
      lateNight: [
        '夜深了，连白龙都要打哈欠了，早点休息吧。',
        '把未完的念头丢进闪念箱，安心去睡个好觉。'
      ],
      idleChatter: [
        '作为大前辈，守住你的日程和灵感可是拿手好戏。',
        '（轻轻甩了甩龙尾）今天想先完成哪件事呢？',
        '记得给自己留一点不赶时间的喘息空隙。'
      ],
      alertTask: [
        '到点啦，你排好的计划正在等你验收。',
        '轻声提醒：有一项日程时间到了哦。'
      ],
      alertAnime: [
        '好消息，你关注的番剧更新了，直达 Kazumi 吧~',
        '新的一集就位啦，点击下方立刻开看！'
      ]
    }
  },
  {
    id: 'glm',
    srcDir: 'glm',
    name: '智谱娘',
    subtitle: 'GLM 娘',
    tier: 2,
    defaultFacing: 'right',
    files: {
      avatar: 'avatar.webp',
      idle: 'idle.webp',
      blink: 'idle-blink.webp',
      pet_head: 'pat.webp',
      poke_body: 'puffed.webp',
      drag: 'surprised.webp',
      eat: 'drink.webp',
      alert: 'asking.webp',
      sleep: 'sleeping.webp',
      watch_anime: 'reading.webp',
      peek_left: 'edge_left_peek.webp',
      peek_right: 'edge_right_peek.webp'
    },
    dialogue: {
      tapHead: [
        '哼哼，黑狐狸耳朵可不是谁都能摸的哦~',
        '手感不错吧？记得今天也要把计划清掉！',
        '（晃晃狐尾）看在你这么乖的份上，多提醒你一次。'
      ],
      pokeBody: [
        '哎呀！小心狐狸咬人哦（轻咬）~',
        '别戳啦别戳啦，我可不是软柿子！',
        '哼，要帮忙就直说嘛。'
      ],
      drag: [
        '呜哇，狐狸起飞啦！抓稳别摔着~',
        '换个好位置蹲点，继续盯着你的待办！',
        '贴边边偷看最适合本狐狸了。'
      ],
      feed: [
        '咕嘟咕嘟~ 好喝！算你有良心没忘记我。',
        '能量补满，接下来也包在我身上！',
        '谢谢投喂，心情瞬间升到满分~'
      ],
      feedEmpty: [
        '没零食了呀……去搞定一条待办或追番 +1 补货吧。',
        '空碗可打动不了聪明的黑狐狸哦~'
      ],
      taskDone: [
        '漂亮！搞定一条，零食 +1 记账啦。',
        '效率超高嘛，继续保持！'
      ],
      noteSaved: [
        '灵感收进小口袋，零食 +1 到账~',
        '不错的点子，先替你锁好！'
      ],
      animeWatch: [
        '追番 +1！双倍零食，我安静陪你看。',
        '这集节奏不错嘛，窝在旁边一起追~'
      ],
      coding: [
        '敲代码记得活动手腕哦，本狐狸看着呢。',
        '别死磕太久，起来喝杯水思路更灵。'
      ],
      video: [
        '抓到摸鱼一只！……看完这集记得干正事哦。',
        '好啦，适当歇会儿也不错~'
      ],
      lateNight: [
        '狐狸都要困成一团了，你也快去睡吧！',
        '深夜啦，明天的事情明天再优雅搞定。'
      ],
      idleChatter: [
        '（甩甩毛茸茸的大尾巴）今天有什么计划？',
        '有灵感随时按快录热键丢过来~',
        '稳扎稳打，一点都不慌。'
      ],
      alertTask: [
        '提醒到点啦！快去搞定它拿零食~',
        '叮咚，计划时间到咯！'
      ],
      alertAnime: [
        '新番更新啦！直达 Kazumi 看番去~',
        '蹲到更新了，快点开看看！'
      ]
    }
  },
  {
    id: 'kimi',
    srcDir: 'kimi',
    name: 'Kimi 娘',
    subtitle: '月亮音乐少女',
    tier: 2,
    defaultFacing: 'right',
    files: {
      avatar: 'avatar.webp',
      idle: 'idle.webp',
      blink: 'idle-blink.webp',
      pet_head: 'pat.webp',
      poke_body: 'puffed.webp',
      drag: 'surprised.webp',
      eat: 'drink.webp',
      alert: 'asking.webp',
      sleep: 'sleeping.webp',
      watch_anime: 'reading.webp',
      peek_left: 'edge_left_peek.webp',
      peek_right: 'edge_right_peek.webp'
    },
    dialogue: {
      tapHead: [
        '唔……摸头会打断节奏的啦，不过还挺舒服。',
        '像拉出一段温柔的泛音一样，心情变好了。',
        '我一直在月光下帮你记着那些容易忘的小事呢。'
      ],
      pokeBody: [
        '呀，音符都要被你戳飞啦！',
        '别乱戳，小心我给你来一段快板催办曲~',
        '在呢在呢，想先听提醒还是先记灵感？'
      ],
      drag: [
        '哇，琴弓都要滑掉了，慢一点拎呀~',
        '换个安静的角落继续伴奏吧。',
        '靠在屏幕边缘也不错，刚好看看夜景。'
      ],
      feed: [
        '谢谢这份暖暖的饮品，嗓子舒服多啦。',
        '补充满灵感和能量，继续陪你走完今天~',
        '嗯，甜度刚刚好呢。'
      ],
      feedEmpty: [
        '暂时没有小零食啦，完成待办或追番 +1 就能攒到哦。',
        '不急，先谱完眼前这一小节吧。'
      ],
      taskDone: [
        '完成一条！像收好一个完美的休止符~',
        '干得漂亮，零食 +1 已收入囊中。'
      ],
      noteSaved: [
        '接住你的闪念啦，好旋律最怕转身就忘。',
        '长长的灵感笔记我也替你稳稳记住，零食 +1~'
      ],
      animeWatch: [
        '追番 +1！双倍奖励到手，安静陪你听片尾曲。',
        '这一季的配乐真好听呢，慢慢看吧。'
      ],
      coding: [
        '键盘敲击声很有节奏呀，记得别太紧绷。',
        '累了就深呼吸一下，听首轻音乐吧。'
      ],
      video: [
        '偶尔放松听点有趣的内容很棒，别忘掉待办就好。',
        '嗯，休息一会儿再继续吧。'
      ],
      lateNight: [
        '月亮已经很高啦，今晚早点休息吧。',
        '哈欠……夜深了，明天再继续未完的乐章。'
      ],
      idleChatter: [
        '再长的心事与灵感，我都能替你好好收着。',
        '♪ 轻声提醒：别忘了给自己留一点放空时间。',
        '今天也在屏幕边安静伴奏哦。'
      ],
      alertTask: [
        '叮咚，有一条日程奏响提醒啦。',
        '到点咯，处理完就能轻松一下了。'
      ],
      alertAnime: [
        '你追的番更新啦，点击下方直达 Kazumi~',
        '新的一集上线了，准备开看吧！'
      ]
    }
  },
  {
    id: 'qwen',
    srcDir: 'qwen',
    name: '千问娘',
    subtitle: '国风千金',
    tier: 2,
    defaultFacing: 'right',
    files: {
      avatar: 'avatar.webp',
      idle: 'idle.webp',
      blink: 'idle-blink.webp',
      pet_head: 'pat.webp',
      poke_body: 'puffed.webp',
      drag: 'surprised.webp',
      eat: 'drink.webp',
      alert: 'asking.webp',
      sleep: 'sleeping.webp',
      watch_anime: 'reading.webp',
      peek_left: 'edge_left_peek.webp',
      peek_right: 'edge_right_peek.webp'
    },
    dialogue: {
      tapHead: [
        '咯咯，你这摸头的动作真温柔呢。',
        '发簪都要歪啦，不过我很开心哦~',
        '放心吧，今天的大小琐事我都替你妥帖记着。'
      ],
      pokeBody: [
        '哎呀，可不许这样调皮地戳人呀。',
        '有什么事吩咐一声便好，不必动手啦~',
        '哼，若是再戳，就把茶点分你一半（其实还是我的）。'
      ],
      drag: [
        '哇，裙摆要飘起来了，慢些轻些呀~',
        '换处风景也挺雅致，正合我意。',
        '靠在屏幕边偷偷看你忙活，倒也惬意。'
      ],
      feed: [
        '多谢款待，这盏清茶甚合心意~',
        '喝过茶点，精神焕发，继续陪着你。',
        '待客之道满分，今天也算圆满啦。'
      ],
      feedEmpty: [
        '茶点已经用完咯，完成待办或追番 +1 便会添上。',
        '不妨先把手头的小事理顺，再回来歇茶吧。'
      ],
      taskDone: [
        '办得真利落，又妥帖解决了一件事。',
        '步步稳妥，零食 +1 归我啦~'
      ],
      noteSaved: [
        '这份灵光我已替你收进锦囊，零食 +1。',
        '想到什么便随时记下，从容不迫才最省心。'
      ],
      animeWatch: [
        '追番 +1，双倍茶点奉上，慢慢欣赏吧。',
        '我就在一旁翻翻书册，安静陪着你。'
      ],
      coding: [
        '久坐伤神，记得时不时起身舒展一下呀。',
        '思绪卡住了就歇盏茶，灵感自然来。'
      ],
      video: [
        '闲来逛逛视频也挺有趣，只是莫忘正事咯。',
        '放松片刻便好，待办我会温柔盯着。'
      ],
      lateNight: [
        '夜已深沉，早些安歇才是正经事呢。',
        '未完之事记入闪念箱，明早再慢慢料理吧。'
      ],
      idleChatter: [
        '万事不必急于一时，条理分明自会水到渠成。',
        '今日可有新奇念头？随时丢给我替你收好。',
        '（轻摇折扇）微风正好，节奏也很不错呢。'
      ],
      alertTask: [
        '轻声提醒，你定下的计划时辰已到。',
        '叮咚，该处理这一件要紧事啦。'
      ],
      alertAnime: [
        '你追的新番已经更新，点击下面直达 Kazumi~',
        '佳作已就位，正好偷闲赏一集吧。'
      ]
    }
  }
]

async function downloadFile(srcDir, fileName, outPath) {
  const rawUrl = `${RAW_BASE}/${srcDir}/${fileName}`
  try {
    const res = await fetch(rawUrl, { signal: AbortSignal.timeout(20_000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length < 100) throw new Error(`文件异常过小: ${buf.length}B`)
    writeFileSync(outPath, buf)
    return buf.length
  } catch (err) {
    // raw.githubusercontent.com 受阻时自动回退 gh api 下载
    try {
      const b64 = execFileSync(
        'gh',
        ['api', `repos/${REPO}/contents/characters/${srcDir}/${fileName}`, '--jq', '.content'],
        { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 }
      )
      const buf = Buffer.from(b64.replace(/\s+/g, ''), 'base64')
      if (buf.length < 100) throw new Error(`gh api 返回异常: ${buf.length}B`)
      writeFileSync(outPath, buf)
      return buf.length
    } catch (ghErr) {
      throw new Error(
        `下载失败 ${srcDir}/${fileName}: raw=${err instanceof Error ? err.message : String(err)}, gh=${ghErr instanceof Error ? ghErr.message : String(ghErr)}`
      )
    }
  }
}

function getDirSizeBytes(dir) {
  let total = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) total += getDirSizeBytes(full)
    else total += statSync(full).size
  }
  return total
}

async function run() {
  mkdirSync(PETS_DIR, { recursive: true })
  const onlyArg = process.argv.find((a) => a.startsWith('--only='))?.slice(7)
  const onlySet = onlyArg ? new Set(onlyArg.split(',').map((s) => s.trim())) : null
  const targets = onlySet ? SKINS.filter((s) => onlySet.has(s.id)) : SKINS
  for (const skin of targets) {
    const skinDir = join(PETS_DIR, skin.id)
    if (existsSync(skinDir)) {
      rmSync(skinDir, { recursive: true, force: true })
    }
    mkdirSync(skinDir, { recursive: true })
    console.log(`\n==> 导入皮肤: ${skin.id} (${skin.name} · ${skin.subtitle})`)

    const states = {}
    const downloadedFiles = new Set()
    for (const [key, srcFile] of Object.entries(skin.files)) {
      const dstPath = join(skinDir, srcFile)
      if (!downloadedFiles.has(srcFile)) {
        const bytes = await downloadFile(skin.srcDir, srcFile, dstPath)
        downloadedFiles.add(srcFile)
        console.log(`  [OK] ${srcFile} (${(bytes / 1024).toFixed(1)} KB)`)
      }
      if (key !== 'avatar') {
        states[key] = { type: 'image', file: srcFile }
      }
    }

    const manifest = {
      id: skin.id,
      name: skin.name,
      subtitle: skin.subtitle,
      tier: skin.tier,
      renderer: '2d',
      defaultFacing: skin.defaultFacing,
      hitBox: {
        x: 0.16,
        y: 0.08,
        w: 0.68,
        h: 0.88,
        headRatio: 0.44
      },
      avatar: skin.files.avatar,
      license: 'CC BY-NC-SA 4.0',
      author: 'CrossPet / 中文社区二创',
      states
    }
    writeFileSync(join(skinDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')
    writeFileSync(
      join(skinDir, 'dialogue.json'),
      JSON.stringify(skin.dialogue, null, 2) + '\n',
      'utf8'
    )

    const sizeMb = (getDirSizeBytes(skinDir) / (1024 * 1024)).toFixed(2)
    console.log(`  [DONE] ${skin.id} 总大小 ${sizeMb} MB`)
  }
  console.log('\n全部 4 款第一梯队 AI 娘皮肤导入完成！')
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
