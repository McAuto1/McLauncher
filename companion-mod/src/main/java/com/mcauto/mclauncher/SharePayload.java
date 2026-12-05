package com.mcauto.mclauncher;

import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.codec.ByteBufCodecs;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.Identifier;

/** JSON to the Paper plugin on "mclauncher:share": stats sharing requests from the eye screen. */
public record SharePayload(String json) implements CustomPacketPayload {
	public static final Type<SharePayload> TYPE =
		new Type<>(Identifier.fromNamespaceAndPath("mclauncher", "share"));

	public static final StreamCodec<FriendlyByteBuf, SharePayload> CODEC =
		StreamCodec.composite(ByteBufCodecs.STRING_UTF8, SharePayload::json, SharePayload::new);

	@Override
	public Type<? extends CustomPacketPayload> type() {
		return TYPE;
	}
}
