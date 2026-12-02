package com.mcauto.mclauncher;

import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.codec.ByteBufCodecs;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.Identifier;

/** One UTF-8 string (JSON) on "mclauncher:cosmetics", sent by the Paper plugin: who wears what. */
public record CosmeticsPayload(String json) implements CustomPacketPayload {
	public static final Type<CosmeticsPayload> TYPE =
		new Type<>(Identifier.fromNamespaceAndPath("mclauncher", "cosmetics"));

	public static final StreamCodec<FriendlyByteBuf, CosmeticsPayload> CODEC =
		StreamCodec.composite(ByteBufCodecs.STRING_UTF8, CosmeticsPayload::json, CosmeticsPayload::new);

	@Override
	public Type<? extends CustomPacketPayload> type() {
		return TYPE;
	}
}
