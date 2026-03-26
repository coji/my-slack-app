import type { SlackApp, SlackEdgeAppEnv } from 'slack-cloudflare-workers'
import { generateMusic, createMusicPrompt } from '~/services/lyria'

/**
 * 日記ソング機能
 * ユーザーが「歌を作って」などとメンションすると、Lyria 3 APIで音楽を生成してSlackに投稿する
 */
export const registerDiarySongFeature = (
  app: SlackApp<SlackEdgeAppEnv>,
  env: Env,
) => {
  app.event('app_mention', async ({ context, payload }) => {
    const text = payload.text || ''

    // 「歌を作って」「曲を作って」「日記ソング」などのトリガーワードをチェック
    const triggerPatterns = [
      /歌.*作/,
      /曲.*作/,
      /日記ソング/,
      /音楽.*生成/,
      /作曲/,
    ]

    const isTriggered = triggerPatterns.some((pattern) => pattern.test(text))
    if (!isTriggered) {
      return // トリガーワードがなければ何もしない
    }

    const apiKey = env.GOOGLE_AI_API_KEY
    if (!apiKey) {
      await context.say({
        text: 'GOOGLE_AI_API_KEY が設定されていません。管理者に連絡してください。',
        thread_ts: payload.thread_ts || payload.ts,
      })
      return
    }

    // 処理中メッセージを送信
    await context.say({
      text: ':musical_note: 音楽を生成中です... 少々お待ちください :notes:',
      thread_ts: payload.thread_ts || payload.ts,
    })

    // ユーザーのメッセージからプロンプトを抽出（メンション部分を除去）
    const userPrompt = text.replace(/<@[A-Z0-9]+>/g, '').trim()

    // デフォルトのプロンプトまたはユーザー指定のプロンプト
    const musicPrompt =
      userPrompt.length > 10
        ? createMusicPrompt(userPrompt)
        : `日本語のシティポップ風の曲を作ってください。
テーマは「ふつうの日の大切さ」。
温かいボーカルで、30秒程度の曲。
歌詞:
月曜も火曜も水曜も
ふつうの日が重なってく
でもね そのふつうの中に
キラキラが隠れてる`

    const result = await generateMusic(apiKey, musicPrompt)

    if (result.isErr()) {
      console.error('Lyria API error:', result.error)
      await context.say({
        text: `:warning: 音楽生成に失敗しました: ${result.error.message}`,
        thread_ts: payload.thread_ts || payload.ts,
      })
      return
    }

    const { audioData, mimeType } = result.value

    // 音声ファイルをSlackにアップロード
    try {
      // ファイル拡張子を決定
      const extension = mimeType.includes('wav')
        ? 'wav'
        : mimeType.includes('mp3')
          ? 'mp3'
          : 'audio'

      // files.uploadV2 を使用してアップロード
      const uploadResult = await app.client.files.uploadV2({
        channel_id: payload.channel,
        thread_ts: payload.thread_ts || payload.ts,
        file: new Blob([audioData], { type: mimeType }),
        filename: `diary-song-${Date.now()}.${extension}`,
        title: ':musical_note: 日記ソング',
        initial_comment:
          '生成完了！:headphones: Lyria 3 Pro で作成した曲をお楽しみください！',
      })

      if (!uploadResult.ok) {
        throw new Error(uploadResult.error || 'Upload failed')
      }

      console.log('File uploaded successfully:', uploadResult)
    } catch (uploadError) {
      console.error('File upload error:', uploadError)

      // アップロードに失敗した場合は、Base64でエンコードしたデータのダウンロードリンクを提供
      // または単純にエラーメッセージを表示
      await context.say({
        text: `:warning: 音楽は生成できましたが、ファイルのアップロードに失敗しました。\nエラー: ${uploadError instanceof Error ? uploadError.message : 'Unknown error'}`,
        thread_ts: payload.thread_ts || payload.ts,
      })
    }
  })
}
