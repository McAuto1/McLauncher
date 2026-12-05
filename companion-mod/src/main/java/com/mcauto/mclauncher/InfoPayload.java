package com.mcauto.mclauncher;

import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.codec.ByteBufCodecs;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.Identifier;

/** JSON from the Paper plugin on "mclauncher:info": team HUD, restart countdown, stats sharing. */
public record InfoPayload(String json) implements CustomPacketPayload {
	public static final Type<InfoPayload> TYPE =
		new Type<>(Identifier.fromNamespaceAndPath("mclauncher", "info"));

	public static final StreamCodec<FriendlyByteBuf, InfoPayload> CODEC =
		StreamCodec.composite(ByteBufCodecs.STRING_UTF8, InfoPayload::json, InfoPayload::new);

	@Override
	public Type<? extends CustomPacketPayload> type() {
		return TYPE;
	}
}
