const FIELDS: Record<string, string> = {
  display_name: 'Enter a name, up to 30 characters.',
  name: 'Enter a group name, up to 40 characters.',
  title: 'Give the task a name, up to 60 characters.',
  body: 'A penalty needs 3 to 140 characters.',
  target: 'The daily target has to be more than 0 and at most 1,000,000.',
  value: 'Enter a number from 0 to 1,000,000.',
}

/** Turns database and network errors into something a person can act on. The app's own messages pass through. */
export function plainError(message: string) {
  if (/failed to fetch|networkerror|load failed|fetch failed/i.test(message)) {
    return 'No connection. Check your internet and try again.'
  }
  const field = message.match(/violates check constraint "[a-z]+(?:_[a-z]+)*?_(display_name|name|title|body|target|value)_check"/)?.[1]
  if (field) return FIELDS[field]
  if (/violates|invalid input syntax|out of range/.test(message)) return 'Something you typed is not allowed. Check it and try again.'
  return message
}
