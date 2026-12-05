import { hiRes, sources } from "./sources";
import type { Ref } from "./collections";

export const POPULAR_ARTISTS = [
  "Taylor Swift",
  "The Weeknd",
  "Drake",
  "Bad Bunny",
  "Billie Eilish",
  "Ed Sheeran",
  "Ariana Grande",
  "Eminem",
  "Rihanna",
  "Bruno Mars",
  "Dua Lipa",
  "Travis Scott",
  "Kendrick Lamar",
  "Post Malone",
  "Justin Bieber",
  "Coldplay",
  "Imagine Dragons",
  "SZA",
  "Kanye West",
  "Lady Gaga",
  "Beyoncé",
  "Harry Styles",
  "Olivia Rodrigo",
  "Sabrina Carpenter",
  "Doja Cat",
  "Future",
  "21 Savage",
  "Lana Del Rey",
  "Arctic Monkeys",
  "Linkin Park",
  "Michael Jackson",
  "Queen",
  "The Beatles",
  "Nirvana",
  "Red Hot Chili Peppers",
  "Maroon 5",
  "Shakira",
  "Karol G",
  "Peso Pluma",
  "J Balvin",
  "Rauw Alejandro",
  "Feid",
  "Daddy Yankee",
  "Ozuna",
  "Anuel AA",
  "Calvin Harris",
  "David Guetta",
  "Avicii",
  "Martin Garrix",
  "Kygo",
  "Marshmello",
  "Alan Walker",
  "Fred again..",
  "Tiësto",
  "Swedish House Mafia",
  "Juice WRLD",
  "XXXTENTACION",
  "Lil Uzi Vert",
  "Playboi Carti",
  "Metro Boomin",
  "Tyler, The Creator",
  "J. Cole",
  "Lil Baby",
  "Gunna",
  "Young Thug",
  "A$AP Rocky",
  "Mac Miller",
  "Frank Ocean",
  "Childish Gambino",
  "Chris Brown",
  "Central Cee",
  "Dave",
  "Stormzy",
  "Burna Boy",
  "Wizkid",
  "Rema",
  "Tems",
  "BTS",
  "BLACKPINK",
  "Stray Kids",
  "NewJeans",
  "Ufo361",
  "Capital Bra",
  "Apache 207",
  "Luciano",
  "RAF Camora",
  "Shirin David",
  "Cro",
  "Sido",
  "Bonez MC",
  "Gracie Abrams",
  "Chappell Roan",
  "Benson Boone",
  "Hozier",
  "Tame Impala",
  "Lewis Capaldi",
  "Sam Smith",
  "Adele",
  "Miley Cyrus",
  "Selena Gomez",
];

const DISK = "glint-artists";
const disk: Record<string, Ref> = (() => {
  try {
    return JSON.parse(localStorage.getItem(DISK) ?? "{}");
  } catch {
    return {};
  }
})();
const found = new Map<string, Promise<Ref | null>>();

export const knownArtist = (name: string): Ref | null => disk[name] ?? null;

export function findArtist(name: string): Promise<Ref | null> {
  if (disk[name]) return Promise.resolve(disk[name]);
  if (!found.has(name))
    found.set(
      name,
      sources
        .search(name, "youtube")
        .then((r) => {
          const a = r.artists[0];
          if (!a) return null;
          const ref = { id: a.id, source: a.source, type: "artist" as const, title: a.title, sub: "Artist", cover: hiRes(a.cover) ?? a.cover };
          disk[name] = ref;
          localStorage.setItem(DISK, JSON.stringify(disk));
          return ref;
        })
        .catch(() => null),
    );
  return found.get(name)!;
}

export async function warmArtists(names: string[] = POPULAR_ARTISTS) {
  for (const name of names) {
    const ref = disk[name] ?? (await findArtist(name));
    if (ref?.cover) new Image().src = ref.cover;
  }
}
