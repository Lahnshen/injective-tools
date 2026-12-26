// The title and description every proposal made here carries. All of them are legacy (v1beta1) content, which the chain
// checks with ValidateAbstract (cosmos-sdk x/gov/types/v1beta1/content.go): neither may be blank, the title is at most
// 140 and the description at most 10,000 long. Go's len() counts bytes, so these limits are in UTF-8 bytes (an emoji is 4).

export const TITLE_MAX = 140
export const DESCRIPTION_MAX = 10_000

const utf8 = new TextEncoder()

/** The length the chain sees: UTF-8 bytes. */
export const chainLength = (text: string) => utf8.encode(text).length

/** Why this title and description can't be submitted (a disabled button's label), or undefined. */
export function basicsProblem(title: string, description: string): string | undefined {
	if (!title.trim()) return 'Add a title'
	if (chainLength(title) > TITLE_MAX) return 'Title too long'
	if (!description.trim()) return 'Add a description'
	if (chainLength(description) > DESCRIPTION_MAX) return 'Description too long'
}
