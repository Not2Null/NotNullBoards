/** A sentence, or the forms of a sentence that counts something. English uses `one` and `other`; Arabic all six. */
export type Plural = { zero?: string; one: string; two?: string; few?: string; many?: string; other: string };
export type Entry = string | Plural;
export type Messages = Record<string, Entry>;

/** The same keys as the English, no more and no fewer. */
export type Translation<T extends Messages> = { [K in keyof T]: T[K] extends string ? string : Required<Plural> };

type Names<S> = S extends `${string}{${infer Name}}${infer Rest}` ? Name | Names<Rest> : never;
/** The placeholders an English entry asks for. A plural always needs `count`. */
export type ParamNames<E> = E extends string ? Names<E> : E extends object ? Names<E[keyof E]> | 'count' : never;
export type Params<E, V = string | number> = { [P in ParamNames<E>]: P extends 'count' ? number : V };
/** No second argument for a sentence without placeholders, and a required one otherwise. */
export type Args<E, V = string | number> = [ParamNames<E>] extends [never] ? [] : [params: Params<E, V>];
