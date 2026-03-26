import { errAsync, okAsync, ResultAsync } from 'neverthrow'
import type { LyriaApiError } from '~/errors'

interface LyriaGenerationResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        inlineData?: {
          mimeType: string
          data: string // base64 encoded audio
        }
      }>
    }
  }>
  error?: {
    message: string
    code: number
  }
}

interface GeneratedMusic {
  audioData: ArrayBuffer
  mimeType: string
}

/**
 * Lyria 3 Pro APIを使用して音楽を生成する
 * @param apiKey Google AI API Key
 * @param prompt 音楽生成のプロンプト
 * @returns 生成された音楽データ
 */
export function generateMusic(
  apiKey: string,
  prompt: string,
): ResultAsync<GeneratedMusic, LyriaApiError> {
  const endpoint =
    'https://generativelanguage.googleapis.com/v1beta/models/lyria-realtime-exp:generateContent'

  return ResultAsync.fromPromise(
    fetch(`${endpoint}?key=${apiKey}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: prompt,
              },
            ],
          },
        ],
        generationConfig: {
          responseModalities: ['AUDIO'],
        },
      }),
    }),
    (err) =>
      ({
        type: 'LyriaApiError',
        message: 'Failed to call Lyria API',
        cause: err,
      }) satisfies LyriaApiError,
  )
    .andThen((response) => {
      if (!response.ok) {
        return errAsync({
          type: 'LyriaApiError',
          message: `Lyria API returned ${response.status}: ${response.statusText}`,
        } satisfies LyriaApiError)
      }
      return ResultAsync.fromPromise(
        response.json() as Promise<LyriaGenerationResponse>,
        (err) =>
          ({
            type: 'LyriaApiError',
            message: 'Failed to parse Lyria API response',
            cause: err,
          }) satisfies LyriaApiError,
      )
    })
    .andThen((data) => {
      if (data.error) {
        return errAsync({
          type: 'LyriaApiError',
          message: `Lyria API error: ${data.error.message}`,
        } satisfies LyriaApiError)
      }

      const audioContent = data.candidates?.[0]?.content?.parts?.[0]?.inlineData
      if (!audioContent?.data) {
        return errAsync({
          type: 'LyriaApiError',
          message: 'No audio content in Lyria API response',
        } satisfies LyriaApiError)
      }

      // Base64をArrayBufferに変換
      const binaryString = atob(audioContent.data)
      const bytes = new Uint8Array(binaryString.length)
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i)
      }

      return okAsync({
        audioData: bytes.buffer,
        mimeType: audioContent.mimeType || 'audio/wav',
      })
    })
}

/**
 * 日記の内容から音楽生成用のプロンプトを作成する
 */
export function createMusicPrompt(
  diaryContent: string,
  style?: string,
): string {
  const defaultStyle = 'シティポップ風の温かいメロディ、日本語ボーカル'
  const musicStyle = style || defaultStyle

  return `以下の日記の内容をもとに、${musicStyle}の曲を作成してください。

日記の内容:
${diaryContent}

曲の要件:
- 30秒程度の長さ
- 歌詞は日記の感情やキーワードを反映
- 明るく前向きな雰囲気`
}
