// Display metadata only: never infer a binding from a book title or embedded book name.
export function buildWorldbookOwners({characters=[],charLore=[],personas={},descriptions={},cache={},worldNames=[]}={}){
 const names=new Set(worldNames),owners=new Map(),byIdentity=new Map();
 const add=(book,kind,name)=>{if(typeof book!=='string'||!names.has(book)||!name)return;let item=owners.get(book);if(!item)owners.set(book,item={characters:[],users:[]});if(!item[kind].includes(name))item[kind].push(name);};
 for(const card of characters){
  if(!card?.avatar)continue;
  const name=String(card.name||card.data?.name||card.avatar.replace(/\.[^.]+$/,'')).trim();
  byIdentity.set(card.avatar,name);byIdentity.set(card.avatar.replace(/\.[^.]+$/,''),name);if(!byIdentity.has(name))byIdentity.set(name,name);
  const primary=card.shallow?cache[card.avatar]?.primary:card.data?.extensions?.world??card.extensions?.world??card.world;
  add(primary,'characters',name);
 }
 for(const entry of charLore||[]){const name=byIdentity.get(entry?.name);if(name)for(const book of entry.extraBooks||[])add(book,'characters',name);}
 for(const [id,description] of Object.entries(descriptions||{}))add(description?.lorebook,'users',String(personas[id]||id));
 return owners;
}
export function ownerNote(owners){return [owners?.characters?.length?'角色：'+owners.characters.join('、'):'',owners?.users?.length?'User：'+owners.users.join('、'):''].filter(Boolean).join(' · ');}
export function characterBinding(card){return {primary:String(card?.data?.extensions?.world??card?.extensions?.world??card?.world??'').trim()};}

export function getLoadedWorldbooks({context, powerUser, chatWorldKey, globalBooks, charLore, cache, worldNames}) {
    const {characters = [], groups = [], characterId, groupId, chatMetadata} = context;
    const group = groupId == null ? null : groups.find(item => String(item.id) === String(groupId));
    const cards = groupId == null
        ? [characterId == null ? null : characters[characterId]]
        : (group?.members || []).map(avatar => characters.find(card => card?.avatar === avatar));
    const available = new Set(worldNames);
    const valid = names => [...new Set(names.filter(name => available.has(name)))];
    const characterBooks = cards.flatMap(card => {
        if (!card?.avatar) return [];
        const file = card.avatar.replace(/\.[^/.]+$/, '');
        const extra = charLore?.find(binding => binding.name === file)
            ?? charLore?.find(binding => binding.name === card.avatar);
        return [characterBinding(card).primary || (card.shallow ? cache[card.avatar]?.primary : undefined),
            ...(extra?.extraBooks || [])];
    });

    return [
        ['角色世界书', valid(characterBooks)],
        ['人设世界书', valid([powerUser?.persona_description_lorebook])],
        ['全局世界书', valid(globalBooks || [])],
        ['聊天世界书', valid([chatMetadata?.[chatWorldKey]])],
    ];
}
